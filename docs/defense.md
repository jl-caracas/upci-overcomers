# Defense rehearsal and validation

Use fictional records for the rehearsal. The rubric accepts a running local instance. Run the checks below from the repository root, with the Supabase environment configured as described in the [setup guide](../README.md).

## Start the app and run the checks

```sh
npm ci
npx playwright install chromium firefox webkit
npm run lint
npm run build
npm test
npm audit
```

`npm test` starts the production build on `127.0.0.1:3100`. It checks the API, giving calculations, layout, visible controls, keyboard navigation, and WCAG A and AA automated rules in Chromium, Firefox, and WebKit. Open the report with `npx playwright show-report playwright-report/production`. Each browser’s giving and video test attaches navigation timing, transfer size, and the number of reel requests before play. The accessibility scan covers the site's markup and excludes the third-party Facebook iframe.

For the role checks, start a separate **local development** server with the built-in fictional demo accounts seeded and `DEMO_MODE=true`. Use `npm run dev -- --hostname 127.0.0.1`. In another terminal, run:

```sh
CHMS_TEST_DEMO=1 npm test
```

This signs in as Member, Finance Admin, and Super Admin, then exercises live Supabase reads and access denials without changing business records. It also signs in as a member in a mobile-sized browser and checks navigation. Use `npx playwright show-report playwright-report/demo` to review the results. The suite uses `http://localhost:3000` by default. Set `CHMS_TEST_BASE_URL` to a different local port when needed.

For the classroom, open `http://localhost:3000` for the landing page and `http://localhost:3000/portal` for the quick-demo chooser. Use separate browser profiles for Member, Finance Admin, and Super Admin. Use a standard approved Auth account to show the ordinary PIN or backup flow. Quick demo accounts skip the PIN.

## Recorded validation

On December 8, 2026, the production build, lint, and dependency audit passed. The production suite passed **20 of 20** checks, including five API and giving-calculation tests and five browser tests per engine. The local demo suite passed **4 of 4** checks across three roles and a mobile member session. The public login and landing pages had no violations in the automated axe rules tested. Manual screen-reader testing and the authenticated write rehearsal remain separate checks.

The landing measurement below uses the local production build with no traffic throttling. The document transfer column measures the HTML navigation, excluding scripts, images, and other assets. These are smoke measurements rather than field performance scores.

| Browser engine | DOM content loaded | Document transfer | Reel requests before play |
|---|---:|---:|---:|
| Chromium | 95 ms | 10,425 bytes | 0 |
| Firefox | 161 ms | 10,425 bytes | 0 |
| WebKit | 329 ms | 10,443 bytes | 0 |

The 24 KB poster keeps the reel visible while its 3 MB video waits for playback. The reel provides English captions and a written description.

## Rehearsal sequence

| Step | Action | Expected evidence |
|---|---|---|
| 1. Introduce the system | Open the public site. Resize to a phone. Open the navigation with Space, Tab through links, and press Escape. Show Watch Live and the portal entry. | Explain the public and private audience split. Show the keyboard focus moving as expected. |
| 2. Verify role boundaries | Sign in as Member, then Finance Admin and Super Admin in separate profiles. Compare the dock and protected actions. | The member sees their own giving. Finance Admin sees Finance. Super Admin can review security roles. |
| 3. Verify a GCash receipt | In an isolated fictional-data project, have Finance record a GCash gift for a demo member. Upload a fictional receipt as the member, reject with a reason, replace it, then verify as Finance. Refresh the reports. | The status progresses from receipt required to review and then verified. The verified total changes only after verification. The rejection reason and replacement stay on the same record. |
| 4. Test a booking conflict | In the same isolated project, submit two overlapping requests as the member. Approve one as Super Admin or Reservation Manager. Attempt to approve the second. | The first booking appears on Calendar. The second remains pending and shows a conflict message. |
| 5. Explain the boundaries | Walk through authentication and authorization, the giving transaction and receipt storage, and the database booking constraint. | Each presenter identifies their own contribution and explains one decision or defect they resolved. |
| 6. Rehearse optional features | If the test environment is configured, test push delivery on a real phone, OCR with a sample slip, and backups with a normal unlocked Super Admin. | Record successful runs separately. Allow time for OCR’s first model download. A backup run is complete after checking the export and testing restoration in a separate database. |

## Evidence to bring

| Rubric requirement | Where to find it |
|---|---|
| Objectives, scope, user flows, and wireframes | [Requirements](requirements.md) |
| Responsive pages and source code | [Landing page](../app/page.tsx), [portal](../app/portal/page.tsx), and the running local app |
| Database schema and setup scripts | [Foundation](../supabase/001_foundation.sql), [integrity and security](../supabase/002_integrity_and_security.sql), and the [ordered setup](../README.md#set-up-the-existing-supabase-project) |
| API and integration documentation | [API reference](api.md) |
| Functional, accessibility, browser, and security results | [Test sources](../tests), report from the commands above, and observations from the fictional-data rehearsal |
| Performance and deployment | Local production preview, build log, and navigation measurements in the test report |
| Source control, setup, and user documentation | Current Git checkout, [setup guide](../README.md), and [user guide](user-guide.md) |
| Demonstration and individual contributions | The live walkthrough and each presenter’s explanation |

For a handoff, package the current Git checkout, including the required source and migrations. Use the old defense-mode ZIP only as a reference for its narrower demo patch. Keep `.env.local`, private backup files, personal records, and authentication data out of the submission.
