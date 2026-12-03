# Plan

Answer each of these, in your own words.

- How did you break the work into sessions?

I divided the development work into smaller sessions, with each session focusing on a specific part of the Procurement Management System.

The work was organized into the following major sessions:

1. **Planning and UI Design:** Understanding the assignment requirements, identifying the two user roles, and preparing the frontend designs.

2. **Frontend Development:** Converting the designs into reusable Next.js pages and components, including requester and approver dashboards, requisition forms, listing pages, and receiving screens.

3. **Backend Module 1 – Foundation and Authentication:** Setting up the Express application, database connection, user management, login, registration, and role-based authorization.

4. **Backend Module 2 – Requisition Management:** Implementing requisition creation, editing, line items, submission, archiving, and restoration.

5. **Backend Module 3 – Approval Workflow:** Implementing approver assignment, approval, rejection, bulk approval, and audit history.

6. **Backend Module 4 – Ordering and Receiving:** Implementing purchase ordering, partial receiving, receipt records, and receiving history.

7. **Backend Module 5 – Dashboard and Analytics:** Developing dashboards, search, filters, pagination, analytics, and CSV export.

8. **Backend Module 6 – Overdue Alerts:** Implementing overdue delivery alerts, dismissal functionality, and due-date revision handling.

9. **Integration and Documentation:** Connecting the frontend with backend APIs, testing the application, and preparing architecture, schema, decisions, AI prompts, and submission documentation.

Breaking the project into these sessions helped me focus on one major functionality at a time and made the overall development process easier to manage.


- What order did you build in, and why that order?

I followed a dependency-based development order, starting with the application foundation and then building the features that depended on it.

1. **Frontend Design and Structure:** I first prepared the UI designs and converted them into a Next.js application to establish the user interface and required pages.

2. **Backend Foundation and Authentication:** Next, I implemented the backend structure, database models, authentication, and role-based authorization because all protected features depend on identifying and authorizing users.

3. **Requisition Management:** I then developed requisition creation, editing, line items, submission, archiving, and restoration because requisitions are the core entities of the system.

4. **Approval Workflow:** After requisition management, I implemented approver assignment, approval, rejection, bulk approval, and audit history because these operations depend on existing requisitions.

5. **Ordering and Receiving:** Once the approval workflow was in place, I implemented ordering and partial receiving because only approved requisitions can proceed to the ordering stage.

6. **Dashboards, Search, and Analytics:** I built dashboard summaries, filtering, pagination, analytics, and CSV export using the requisition and workflow data.

7. **Overdue Alerts:** Finally, I implemented overdue delivery alerts and dismissal handling because these features depend on requisition delivery dates and receiving status.

8. **Integration, Testing, and Documentation:** I then focused on connecting the frontend and backend, checking business rules, running tests, and preparing the project documentation.

I chose this order because each stage builds on the data and functionality introduced in the previous stages. It reduced dependency-related issues and allowed me to develop and validate the system incrementally.


- What did you estimate versus what it actually took?

Initially, I estimated that the project would take around 12 hours to complete. However, it actually took approximately 15–16 hours. The additional time was mainly spent understanding the requirements in detail, implementing the frontend and backend, handling complex business rules, debugging issues, testing different workflows, and preparing the documentation. The project took longer than expected because ensuring that all modules worked correctly together required more effort than initially anticipated.


- What did you cut when you ran short?

Due to the limited development time, I prioritized the core procurement workflow and essential business rules over additional features. I kept the implementation focused on authentication, requisition management, approval workflows, ordering, partial receiving, audit history, dashboards, and overdue alerts. Some enhancements, such as email and push notifications, external ERP integrations, advanced reporting, and a separate mobile application, were left out. I also prioritized completing the backend functionality and documentation rather than spending additional time on minor UI refinements. These decisions helped me focus on delivering the most important assignment requirements within the available time.