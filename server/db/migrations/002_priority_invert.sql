-- One-time inversion of legacy priorities to P1 (critical) .. P5 (low)
UPDATE tasks SET priority = 1 WHERE priority < 1;
UPDATE tasks SET priority = LEAST(5, ROUND(priority / 2.0)::SMALLINT) WHERE priority > 5;
UPDATE tasks SET priority = 6 - priority;
