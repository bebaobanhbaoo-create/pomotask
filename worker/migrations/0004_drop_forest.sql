-- The forest (plant-a-tree) feature was replaced by the virtual pets before it
-- was ever written to. Nothing in worker/src has ever read or written this
-- table; drop it so the schema matches the app.
DROP TABLE IF EXISTS forest;
