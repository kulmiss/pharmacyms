# Tests

There are 3 kinds of tests. Each file starts with a line that says what it checks.

| Folder | What it tests | How to run |
| --- | --- | --- |
| `tests/*.test.ts` | Small parts of the code, with no app and no database (unit tests). | `npm test` |
| `tests/api/` | The real running test app, through its API (the addresses the screens call). | `npm run test:api` |
| `tests/e2e/` | The real screens, clicked in Chrome, Firefox and Safari's engine (end to end). | `npm run test:e2e` |

The API and screen tests need the test app first: `npm run build`, then `scripts/test-server.sh`.
It uses a separate test database and a fake Twilio, so no real messages are sent.

## File names

- A normal name (like `website.test.ts`) tests one feature.
- A test for a repaired bug stands with the tests of its feature, or in a file that starts with `fixes-`.
  It failed before the bug was fixed, so the bug can not come back.
- `helpers.ts`, `db.ts` and `fake-twilio.ts` are shared helpers, not tests.
