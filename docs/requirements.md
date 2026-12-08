# Church management system requirements

The system gives visitors a public place to learn about UPCI Overcomers Church and gives approved members and church staff a shared portal for records, giving, bookings, and communication. The public site is at `/`. The member portal is at `/portal`.

## Scope and acceptance

| Requirement | Users | Acceptance check |
|---|---|---|
| Public information | Visitors | Browse church details, leadership, ministries, and next steps at phone, tablet, and desktop widths. Watch Live opens the church’s YouTube channel. The Facebook panel offers a direct link to the page. |
| Membership and sign-in | Members and Membership Admins | A registrant waits for approval. An approved member can sign in and unlock their portal. A staff member can link an approved account to the correct member record. |
| Calendar and directory | Approved members and authorized staff | Members can view the directory and current events. Date filters validate their inputs. Staff actions are available according to role. |
| Giving and receipts | Members and Finance Admins | Finance records cash or GCash. A member can upload a receipt for their pending gift. Verified-only totals exclude a pending GCash gift, then include it after verification. A rejected receipt carries a reason and can be replaced. |
| Building reservations | Members, Reservation Managers, and Super Admins | A request starts pending. An approver can decide it. The database rejects approval of two overlapping whole-building bookings. |
| Communication | Members and authorized staff | Published announcements appear in the portal. Eligible members can opt in to push on a compatible device. Scheduled birthday and pledge notifications require a configured daily job. |
| Administration and recovery | Authorized staff and Super Admins | Assigned roles govern the website editor, member management, security, and backups. The audit trail attributes important administrative actions. |
| Accessibility and performance | All users | Pages fit supported widths, show keyboard focus, and expose labels. The mobile menu moves focus to its links and closes with Escape. The sanctuary reel loads on request. |

Giving tracks transactions and receipts. Payments take place outside the portal. Member records require a live connection. Attendance and prayer-request submission are outside this release’s scope.

## User flows

```mermaid
flowchart LR
    A[Visitor opens public site] --> B[Open Member Portal]
    B --> C{Approved account}
    C -- Yes --> D[Sign in and enter PIN]
    C -- No --> E[Register and wait for approval]
    E --> F[Membership Admin links the account]
    F --> D
    D --> G[Portal shows role-based sections]
```

```mermaid
flowchart LR
    A[Finance records GCash gift] --> B[Pending receipt]
    B --> C[Member uploads receipt]
    C --> D[Finance reviews external transfer]
    D -- Reject with reason --> E[Member sees reason]
    E --> C
    D -- Verify --> F[Gift enters verified totals]
```

```mermaid
flowchart LR
    A[Member enters reservation details] --> B[Pending request]
    B --> C[Authorized approver reviews date and purpose]
    C -- Reject --> D[Rejected]
    C -- Approve --> E{Overlaps approved booking}
    E -- Yes --> F[Conflict shown, request stays pending]
    E -- No --> G[Approved booking appears on calendar]
```

## Interface wireframes

These low-fidelity layouts describe the navigation and the order of content. The mobile layout stacks columns and allows the portal dock to scroll horizontally when needed.

```text
PUBLIC LANDING PAGE
+-------------------------------------------------------------------+
| Church identity        Main navigation             Member Portal  |
+-------------------------------------------------------------------+
| Hero message                Service time and location               |
| [Open Member Portal] [Watch Live]                                   |
+-------------------------------------------------------------------+
| Welcome and values                      [Play sanctuary reel]      |
+-------------------------------------------------------------------+
| Pastor and leadership portraits                                    |
| Ministry photo cards                                               |
+-------------------------------------------------------------------+
| Next Steps cards                                                   |
| Facebook updates and feed                                          |
| Giving and amount selection                                        |
+-------------------------------------------------------------------+
| Service details and footer links                                    |
+-------------------------------------------------------------------+

PORTAL OVERVIEW
+-------------------------------------------------------------------+
| Church home            Current section           Alerts and account|
+-------------------------------------------------------------------+
| Overview                 [My giving] [Church giving, if allowed]   |
| Verified giving       Pledges       Year to date       Change       |
+-------------------------------------------------------------------+
| Giving trend                              Pledge progress           |
| [Weekly] [Monthly] [Quarterly] [Yearly]                               |
+-------------------------------------------------------------------+
| Announcements, upcoming events, and shortcuts                      |
+-------------------------------------------------------------------+
| Overview  Directory  Calendar  Giving  Bookings  Other role tools |
+-------------------------------------------------------------------+
```

## Architecture and data

The Next.js landing page and portal use React components and CSS, with Route Handlers for server operations. Supabase Auth supplies the account identity. Route handlers check membership, PIN unlock, and permissions before using the server-side Supabase client. PostgreSQL stores member records, role assignments, contributions, and reservations. Receipt images live in private Storage. Giving amounts are stored as integer centavos and converted for display.

The data model starts with [the foundation migration](../supabase/001_foundation.sql). [Integrity and security](../supabase/002_integrity_and_security.sql) defines table security and database safeguards. [The API reference](api.md) maps screens to endpoints and validation.
