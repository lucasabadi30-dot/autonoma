-- Only meaningful on a throwaway database (tests / local). Never roll back to
-- zero in staging or production.
drop extension if exists vector;
drop extension if exists citext;
drop extension if exists pgcrypto;
