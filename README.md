# ONE LUXURY INTERIOR

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 21.2.19.

## Development server

To start a local development server, run:

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Firebase backend

The Angular app initializes Firebase Authentication and Cloud Firestore from `src/app/firebase/firebase.ts`. Sign-in and account creation use Firebase Email/Password Authentication. Firestore access is scoped by user UID in `firestore.rules`.

Enable **Email/Password** in Firebase Console under **Authentication → Sign-in method**. Project and inventory data is stored in a shared `companies/one-luxury-interior` workspace. Membership records assign `superAdmin`, `admin`, or `staff`; Firestore rules enforce company membership and write permissions. The first Super Admin must be bootstrapped once in the Firebase Console at `companies/one-luxury-interior/members/{authUid}` with `email`, `displayName`, `role: "superAdmin"`, and `active: true`. After that, the Team & Roles page can assign roles to other registered accounts.

Publish the current rules in `firestore.rules` from Firebase Console (**Firestore Database → Rules**) or with the Firebase CLI. Your old per-user records remain under `users/{uid}`; on the first Super Admin access, existing browser data is copied into the company workspace. The app shows a warning when cloud sync fails. Data refreshes from Firestore at sign-in/app reload; live multi-device updates and server-side atomic stock deductions are still future work.

## Legacy local API

The earlier SQLite API in `backend/` is retained as a local reference and is not connected to the Angular app. It was left in place to preserve any local database files.
## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Vitest](https://vitest.dev/) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.

