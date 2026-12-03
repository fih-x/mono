REVOKE ALL ON passkeys FROM 'mono_app'@'%';
REVOKE ALL ON webauthn_challenges FROM 'mono_app'@'%';
DROP TABLE webauthn_challenges, passkeys;
ALTER TABLE sessions DROP COLUMN scope;
