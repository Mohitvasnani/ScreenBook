package com.mohit.screenbook.hold;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.List;

/**
 * Boxed Long so an absent field is null and @NotNull can fire; a primitive would arrive as 0. A
 * List, not a Set: a Set would collapse [5, 5, 7] and hide a client bug. The duplicate check is in
 * HoldService since no standard annotation expresses it. The cap is enforced server side. The @Size
 * ceiling only rejects absurd payloads; the real limit depends on who is asking, so HoldService
 * enforces it.
 */

public record CreateHoldRequest(
        @NotNull(message = "is required") Long showtimeId,

        @NotNull(message = "is required")
        @Size(min = 1, max = 20, message = "must contain between 1 and 20 seats")
        List<@NotNull(message = "must not contain nulls") Long> seatIds
) {
}