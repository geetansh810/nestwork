---
name: write-tests
description: "Write unit and integration tests that follow the repo's own patterns."
---

# Write tests

1. Find the nearest existing test file and copy its structure, helpers and naming.
2. One behaviour per test, named for the behaviour. Arrange, act, assert.
3. Test the normal path, each edge case in the requirements, and each error path.
4. No sleeps, no real network, no shared global state. Fake the clock and the network.
5. A test must fail without the change and pass with it. Check that.
