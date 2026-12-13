---
name: safe-db-migration
description: "Reversible migrations that do not lock tables, with a backfill plan."
---

# Safe database migration

1. Write the migration and its reverse. If it cannot be reversed, say so loudly.
2. Add before you remove: new column nullable, backfill in batches, then add constraints, then switch code, then drop in a later change.
3. No long locks on big tables: add indexes concurrently where the database supports it.
4. Keep the migration and the code that needs it deployable in either order.
5. State how to test it against a copy of real-sized data.
