package com.mohit.screenbook.ratelimit;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.util.List;

/**
 * A token bucket per caller, kept in Redis. It holds up to capacity tokens and refills at
 * refillPerSecond; a request takes one. Capacity is the tolerated burst, the refill rate the
 * sustained rate. The read, refill, take and write run as one Lua script, so two simultaneous
 * requests cannot read the same count and both pass, and a crash cannot leave a half-written
 * bucket. Fails open: if Redis is unreachable the request is allowed and a warning logged, because
 * losing rate limiting beats losing bookings. A denial is remembered in-process for as long as
 * Redis said to wait, so hammering a refused endpoint costs no Redis calls.
 */
@Component
public class RateLimiter {

    private static final Logger log = LoggerFactory.getLogger(RateLimiter.class);

    // KEYS[1] is the bucket, ARGV[1] capacity, ARGV[2] tokens per second. Returns 0 if allowed,
    // else whole seconds until a token exists. Time comes from Redis, so instances agree on the
    // clock. A missing bucket is a full one, so the key can expire once it would have refilled.
    private static final String TOKEN_BUCKET = """
            local capacity = tonumber(ARGV[1])
            local refill = tonumber(ARGV[2])

            local t = redis.call('TIME')
            local now = tonumber(t[1]) + tonumber(t[2]) / 1000000

            local bucket = redis.call('HMGET', KEYS[1], 'tokens', 'ts')
            local tokens = tonumber(bucket[1])
            local ts = tonumber(bucket[2])
            if tokens == nil then
              tokens = capacity
              ts = now
            end

            tokens = math.min(capacity, tokens + (now - ts) * refill)

            local retry = 0
            if tokens >= 1 then
              tokens = tokens - 1
            else
              retry = math.ceil((1 - tokens) / refill)
            end

            redis.call('HSET', KEYS[1], 'tokens', tokens, 'ts', now)
            redis.call('EXPIRE', KEYS[1], math.ceil(capacity / refill))
            return retry
            """;

    private static final DefaultRedisScript<Long> SCRIPT =
            new DefaultRedisScript<>(TOKEN_BUCKET, Long.class);

    private final StringRedisTemplate redis;
    private final Clock clock;
    private final Counter allowed;
    private final Counter denied;
    private final Counter deniedLocally;
    private final Counter unavailable;

    // Caller key to the epoch millisecond until which it is refused. Bounded so distinct keys
    // cannot grow it. Null when the local check is off.
    private final Cache<String, Long> refusals;

    // Without the local check, for tests that count Redis calls.
    RateLimiter(StringRedisTemplate redis, MeterRegistry meters) {
        this(redis, meters, Clock.systemUTC(), false);
    }

    @Autowired
    RateLimiter(StringRedisTemplate redis,
                MeterRegistry meters,
                Clock clock,
                @Value("${screenbook.ratelimit.local-denial:true}") boolean localDenial) {
        this.redis = redis;
        this.clock = clock;
        this.allowed = decisions(meters, "allowed");
        this.denied = decisions(meters, "denied");
        this.deniedLocally = decisions(meters, "denied_local");
        this.unavailable = decisions(meters, "unavailable");
        this.refusals = localDenial
                ? Caffeine.newBuilder()
                        .maximumSize(10_000)
                        .expireAfterWrite(Duration.ofHours(1))
                        .build()
                : null;
    }

    // Tagged by outcome only; a key tag would grow with every caller.
    private static Counter decisions(MeterRegistry meters, String outcome) {
        return Counter.builder("screenbook.ratelimit.decisions")
                .tag("outcome", outcome)
                .register(meters);
    }

    /**
     * retryAfterSeconds is 0 when allowed.
     */
    public record Decision(boolean allowed, long retryAfterSeconds) {
        static final Decision PERMITTED = new Decision(true, 0);

        static Decision denied(long retryAfterSeconds) {
            return new Decision(false, retryAfterSeconds);
        }
    }

    public Decision tryAcquire(String key, int capacity, double refillPerSecond) {
        // Zero refill would divide by zero in the script, and capacity below one could never allow
        // anything.
        if (capacity < 1 || refillPerSecond <= 0) {
            throw new IllegalArgumentException(
                    "capacity must be at least 1 and refillPerSecond above 0");
        }

        if (refusals != null) {
            Long until = refusals.getIfPresent(key);
            if (until != null) {
                long leftMillis = until - clock.millis();
                if (leftMillis > 0) {
                    deniedLocally.increment();
                    return Decision.denied((leftMillis + 999) / 1000);
                }
                refusals.invalidate(key);
            }
        }

        try {
            Long retryAfter = redis.execute(SCRIPT, List.of(key),
                    Integer.toString(capacity), Double.toString(refillPerSecond));
            if (retryAfter == null || retryAfter == 0) {
                allowed.increment();
                return Decision.PERMITTED;
            }
            denied.increment();
            if (refusals != null) {
                refusals.put(key, clock.millis() + retryAfter * 1000);
            }
            return Decision.denied(retryAfter);
        } catch (DataAccessException e) {
            unavailable.increment();
            log.warn("Rate limiter unavailable, allowing the request: {}", e.getMessage());
            return Decision.PERMITTED;
        }
    }
}