-- Creates the database used by the integration test suite on first boot.
SELECT 'CREATE DATABASE school_test OWNER school_admin'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'school_test')\gexec
