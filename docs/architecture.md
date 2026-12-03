# Architecture

Answer each of these, in your own words, once the system has taken real shape.

- What are the moving pieces, and how do they talk to each other?

The Procurement Management System consists of three main components: Frontend, Backend, and Database.

1. **Frontend:** Built using Next.js, React, TypeScript, and Tailwind CSS. It provides separate interfaces for REQUESTER and APPROVER roles.

2. **Backend:** Built using Node.js, Express.js, and TypeScript. It handles authentication, authorization, business logic, validation, and API requests.

3. **Database:** PostgreSQL stores users, requisitions, line items, approval records, audit history, receipts, and overdue-alert information. Prisma ORM is used to interact with the database.
The frontend communicates with the backend through REST APIs. The backend validates incoming requests, applies business rules, and uses Prisma ORM to read or update data in PostgreSQL.
Authentication is implemented using JWT stored in HttpOnly cookies, passwords are hashed using bcrypt, and Zod is used for request validation.
Thus, the frontend handles user interaction, the backend manages application logic and security, and the database maintains persistent application data.



- Where does each piece run?

The Procurement Management System consists of separate frontend, backend, and database environments.

1. **Frontend:** The Next.js application runs locally on `http://localhost:3000` during development. It is intended to be deployed on Vercel for production hosting.

2. **Backend:** The Node.js and Express.js API runs locally on `http://localhost:4000`. Its API endpoints are available under `/api`. For production, it is intended to run on Render.

3. **Database:** PostgreSQL runs locally during development or can be hosted on Supabase PostgreSQL. It stores all persistent application data.

4. **Prisma ORM:** Prisma runs as part of the backend application and handles communication between the backend services and PostgreSQL.
During local development, the frontend, backend, and database run as separate components and communicate over their configured connections. The intended production setup uses Vercel for the frontend, Render for the backend, and Supabase for the database.



- What is the request path for one representative user action, end to end?

When a requester creates a new purchase requisition, the request follows these steps:

1. **User Interaction:** The requester logs in and opens the Create Requisition page on the Next.js frontend.

2. **Form Submission:** The requester enters the requisition details, including title, vendor information, and line items with quantities and unit prices.

3. **API Request:** On submission, the frontend sends the form data to the Express backend through the centralized API client using a REST API request.

4. **Authentication and Authorization:** The backend verifies the JWT stored in the HttpOnly cookie and checks whether the authenticated user has permission to create a requisition.

5. **Validation:** The backend validates the incoming data using Zod schemas and checks the required fields and business rules.

6. **Business Logic:** The requisition service calculates line totals and the overall requisition amount on the server using decimal-safe calculations. It does not rely on totals submitted by the frontend.

7. **Database Operation:** Prisma ORM saves the requisition and its line items in the PostgreSQL database.

8. **API Response:** The backend sends the created requisition details and an appropriate response to the frontend.

9. **UI Update:** The frontend displays the result and refreshes the relevant requisition information.
This request flow ensures that authentication, validation, calculations, and business rules are handled securely by the backend, while the frontend focuses on user interaction.



- What did you decide *not* to build, and why?

During the development of the Procurement Management System, I made some deliberate decisions to keep the application focused, maintainable, and aligned with the assignment requirements.

1. **Microservices Architecture:** I did not use microservices. Instead, I chose a modular monolithic backend because all the modules share the same database and business workflows. This keeps development, testing, and maintenance simpler.

2. **Separate Authentication Provider:** I did not use Firebase Authentication or Supabase Auth. I implemented authentication in the Express backend using bcrypt for password hashing and JWT with HttpOnly cookies for session management.

3. **Frontend-Only Authorization:** I did not implement permissions only through frontend conditions or a role switcher. User roles and permissions are determined by the authenticated backend session to prevent unauthorized access.

4. **Client-Side Financial Calculations:** I did not rely on frontend calculations for requisition totals or approval eligibility. These calculations and checks are performed on the backend to maintain accuracy and prevent manipulation.

5. **External ERP Integrations:** I did not integrate external ERP, accounting, or vendor-management systems because the assignment focuses on the internal procurement requisition and approval process.

6. **Native Mobile Application:** I did not build separate Android or iOS applications. I focused on developing a responsive web application that can be accessed through a browser.

7. **Email and Push Notifications:** I did not implement a separate email or push-notification service. The application focuses on in-app overdue delivery alerts.
These decisions helped me concentrate on the core requirements, especially authentication, role-based access, approval workflows, partial receiving, audit history, and data consistency, while keeping the architecture manageable.