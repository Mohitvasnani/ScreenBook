package com.mohit.screenbook.auth;

import com.mohit.screenbook.common.Emails;
import com.mohit.screenbook.mail.Mailer;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Optional;
import java.util.UUID;

@Service
public class PasswordResetService {

    private final AppUserRepository users;
    private final PasswordEncoder passwords;
    private final PasswordResetTokens tokens;
    private final RefreshTokens refreshTokens;
    private final Mailer mailer;
    private final String linkBase;

    PasswordResetService(AppUserRepository users, PasswordEncoder passwords,
                         PasswordResetTokens tokens, RefreshTokens refreshTokens,
                         Mailer mailer,
                         @Value("${screenbook.reset.link-base}") String linkBase) {
        this.users = users;
        this.passwords = passwords;
        this.tokens = tokens;
        this.refreshTokens = refreshTokens;
        this.mailer = mailer;
        this.linkBase = linkBase;
    }

    /**
     * Starts a reset and tells the caller nothing, so unknown, rate-limited and real addresses look
     * the same from outside. The token is url-safe Base64 without padding, so it needs no encoding
     * in a query string. Not @Transactional on purpose: the mail must go out after the token is
     * committed, or a rollback leaves a link for a token that does not exist.
     */
    public void request(String rawEmail) {
        String email = Emails.normalise(rawEmail);

        users.findByEmail(email).ifPresent(user -> {
            Optional<String> token = tokens.issue(user.getId());
            token.ifPresent(raw ->
                    mailer.sendPasswordReset(user.getEmail(), "%s?token=%s".formatted(linkBase, raw)));
        });
    }

    /**
     * Spends the token, sets the password, ends every session. Revoking is not optional: a password
     * change that leaves old sessions alive is not one. revokeAll commits in its own transaction so
     * it survives a later throw. Does not sign the user in.
     */
    @Transactional
    public void confirm(ResetPasswordRequest request) {
        UUID userId = tokens.spend(request.token());

        AppUser user = users.findById(userId)
                .orElseThrow(() -> new IllegalStateException(
                        "Reset token references a user that does not exist"));

        user.changePassword(passwords.encode(request.password()));
        users.saveAndFlush(user);

        refreshTokens.revokeAll(userId);
    }
}