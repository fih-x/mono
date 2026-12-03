CREATE TABLE second (n INT);
INSERT INTO second SELECT n + 1 FROM first;
