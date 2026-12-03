-- The token step matches a code's redirect_uri byte for byte: no case or accent folding, no trailing-space padding.
ALTER TABLE oauth_codes MODIFY redirect_uri VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL;
