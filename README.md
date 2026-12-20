# Better Auth adapter & typed field wrappers for Prisma 8

> **Prisma now ships an official adapter: [`@prisma/orm-better-auth`](https://www.npmjs.com/package/@prisma/orm-better-auth).**
>
> Most users should use `@prisma/orm-better-auth` for the database adapter (it supports both Postgres and SQLite, Better Auth `auth check` / `auth generate`, and relation-backed SQL joins) and use **`better-auth-prisma-orm/client`** purely as a runtime-free wrapper to infer Prisma contract column types on Better Auth `additionalFields`.
>
> See [Using purely as a type wrapper with `@prisma/orm-better-auth`](#using-purely-as-a-type-wrapper-with-prismaorm-better-auth) and [Migrating to `@prisma/orm-better-auth`](#migrating-to-prismaorm-better-auth) below. The legacy PostgreSQL `prismaAdapter` export remains available (marked `@deprecated`) for apps that still rely on native JSONB/Zod `additionalFields`, `DateTime(as: temporal)`, or native `consumeOne`/`incrementOne`.

Supports **Prisma 8.0.0-rc.29** and **Better Auth ^1.4.19** (see [Better Auth compatibility](#better-auth-compatibility)).

## Using purely as a type wrapper with `@prisma/orm-better-auth`

Better Auth types `additionalFields` only by its own coarse field types (`string`, `number`, `boolean`, `date`, `json`). Importing from **`better-auth-prisma-orm/client`** lets you derive exact Prisma contract input/output types — such as Postgres enums (`"ADMIN" | "MEMBER"`), branded scalar codecs, and custom extension codecs — on both `auth` and `authClient` while using Prisma's official `@prisma/orm-better-auth` adapter.

The `/client` entrypoint has **zero runtime imports** (it does not load `prismaAdapter`, `@prisma/orm-postgres`, or `temporal-polyfill`), is browser-safe, and works with both **Postgres** and **SQLite** contracts. `@prisma/orm-postgres` and `@prisma/orm-framework` are optional peer dependencies, so SQLite apps do not need them installed.

```sh
pnpm add @prisma/orm-better-auth@8.0.0-rc.29 better-auth-prisma-orm better-auth
```

### Server-side

Use `prismaUserFields<Contract, "User">()` for single-namespace contracts (SQLite's `unbound` namespace or a single Postgres schema), or `prismaUserFields<Contract, "auth", "User">()` when your contract declares multiple namespaces:

```ts
// auth.ts
import { prismaAdapter } from "@prisma/orm-better-auth";
import { betterAuth } from "better-auth";
import { prismaUserFields } from "better-auth-prisma-orm/client";
import type { Contract } from "./prisma/contract";
import { db } from "./prisma/db";

// Example: `role` is a Prisma enum (`enum Role { ADMIN MEMBER }`) or custom scalar codec.
export const userFields = prismaUserFields<Contract, "User">()({
  role: { type: "string", required: true },
});

export const auth = userFields.inferAuth(
  betterAuth({
    database: prismaAdapter(db),
    emailAndPassword: { enabled: true },
    user: { additionalFields: userFields.additionalFields },
  }),
);

type User = typeof auth.$Infer.Session.user; // User["role"] is "ADMIN" | "MEMBER"
```

### Client-side

Import `inferAuthClient` from `better-auth-prisma-orm/client` and reference `userFields` as a type:

```ts
// auth-client.ts
import { createAuthClient } from "better-auth/client";
import { inferAdditionalFields } from "better-auth/client/plugins";
import { inferAuthClient } from "better-auth-prisma-orm/client";
import type { auth, userFields } from "./auth";

export const authClient = inferAuthClient<typeof userFields>()(
  createAuthClient({
    plugins: [inferAdditionalFields<typeof auth>()],
  }),
);

const session = await authClient.getSession();
session.data?.user.role; // "ADMIN" | "MEMBER"
```

`better-auth-prisma-orm/client` also exports the wrapper types `PrismaUserFields`, `TypedPrismaAuth`, and `TypedPrismaClient`.

> Note: `@prisma/orm-better-auth` sets `supportsJSON: false` and `supportsArrays: false`, so Better Auth stringifies `type: "json"` and array fields into `String` columns. Only pass fields to `prismaUserFields` whose Prisma column type matches the runtime value Better Auth reads and writes (enums, custom scalar codecs, dates, numbers, booleans — or `jsonb`/Zod columns if you are still using this package's `prismaAdapter`).

## Migrating to `@prisma/orm-better-auth`

Follow these steps to switch from this package's `prismaAdapter` to Prisma's official `@prisma/orm-better-auth` adapter.

### 1. Check compatibility & schema differences first

Before switching, verify whether your app relies on any behavior where `@prisma/orm-better-auth` differs from this package:

| Area | `better-auth-prisma-orm` | `@prisma/orm-better-auth` | What to do |
| --- | --- | --- | --- |
| **Better Auth version** | `^1.4.19` | `>=1.7.22 <1.8.0` | Upgrade `better-auth` and `@better-auth/core` to at least `1.7.22`. |
| **JSON & array fields (`json`, `string[]`, `number[]`)** | Native (`supportsJSON: true`, `supportsArrays: true`), passes objects/arrays through Prisma codecs. | Stored as text (`supportsJSON: false`, `supportsArrays: false`); Better Auth runs `JSON.stringify` / `JSON.parse` itself. | Convert Better Auth JSON/array columns to `String` (`ALTER TABLE ... TYPE text USING ...`) and drop `zod.*` on `type: "json"` Better Auth fields. |
| **Date fields** | Adapts `DateTime`, `DateTime(as: temporal)`, and `DateTime(as: string)` to/from `Date`. | Requires `DateTime` or `DateTime(storage: timestamp)` reading as JS `Date` (precision ≤ 3). | Switch Better Auth date columns to `DateTime` (or `DateTime(storage: timestamp)`) and re-emit your contract. |
| **Custom model names (`models` option)** | Supports `prismaAdapter(db, { models: { ... } })`. | No `models` option; matches exact name or upper-first alias only. | Move model/field renames into Better Auth's `modelName`, `fields`, or plugin `schema` options. |
| **Optional & extra columns** | No startup contract check. | Validates your emitted contract via `auth check` and before the first request. | Make every optional Better Auth field nullable (`?`) in PSL, and give any extra non-nullable column either `?` or a default (`@default(...)` / `@onCreate(...)`). |
| **Joins** | Separate ORM queries using Better Auth FK metadata (no Prisma relations required). | Single-query SQL `include` when Prisma relations exist; otherwise Better Auth falls back to N+1 queries. | Add Prisma `@relation(...)` fields between `User`, `Session`, `Account`, and plugin models if they don't already exist. |

Due to the lack of JSON column support in the official adapter, and the complexity of converting those columns to text, this package's own adapter (see below) remains supported for the rest of the Prisma 8 development cycle.
Once Prisma 8 is officially released, however, the adapter will be deprecated and this package will be a type wrapper only. Users of the adapter should plan to migrate at or before the transition to Prisma 8.0.

### 2. Install `@prisma/orm-better-auth`

Install the official adapter at the same Prisma version as your database package (plus `@prisma/orm-toolchain` if you plan to run `npx auth@latest generate`):

```sh
pnpm add @prisma/orm-better-auth@8.0.0-rc.29 "better-auth@~1.7.22"
```

- If you **do not** use `prismaUserFields` / `inferAuthClient`, you can remove `better-auth-prisma-orm` (and `temporal-polyfill` if nothing else uses it):

  ```sh
  pnpm remove better-auth-prisma-orm
  ```

- If you **do** want typed `additionalFields`, keep `better-auth-prisma-orm` installed and import only from `better-auth-prisma-orm/client`.

### 3. Update your `auth.ts`

Replace the `prismaAdapter` import (and rename any `prisma8Adapter` usage to `prismaAdapter`):

```diff
- import { prismaAdapter } from "better-auth-prisma-orm";
+ import { prismaAdapter } from "@prisma/orm-better-auth";
+ import { prismaUserFields } from "better-auth-prisma-orm/client"; // only if using typed additionalFields
```

Remove unsupported adapter options (`provider` and `models`) from `prismaAdapter(db, options)`. Supported options in `@prisma/orm-better-auth` are `namespace`, `usePlural`, `transaction`, and `debugLogs`:

```diff
  export const auth = betterAuth({
-   database: prismaAdapter(db, {
-     provider: "postgresql",
-     namespace: "auth",
-     transaction: true,
-     models: { persons: { namespace: "auth", model: "AuthPerson" } },
-   }),
+   database: prismaAdapter(db, {
+     namespace: "auth",
+     transaction: true,
+   }),
+   user: {
+     modelName: "AuthPerson", // configure custom names on Better Auth instead of `models`
+   },
  });
```

### 4. Validate and sync your Prisma contract

Run Better Auth's contract check (or let `auth generate` add missing models, fields, and relations to your PSL contract):

```sh
npx auth@latest check
# or to add missing models/fields to your PSL contract:
npx auth@latest generate
pnpm prisma contract emit
pnpm prisma db update
```

If you were using `prismaUserFields` and `inferAuthClient`, no changes are needed on the client side — just make sure server imports come from `better-auth-prisma-orm/client` rather than `better-auth-prisma-orm`.

---

## Legacy PostgreSQL adapter (`better-auth-prisma-orm`)

> Deprecated in favor of `@prisma/orm-better-auth`. Use this adapter only if you need native PostgreSQL `jsonb`/Zod `additionalFields`, array columns, `DateTime(as: temporal)`/`DateTime(as: string)` adaptation, custom `models` coordinate maps, Better Auth `< 1.7.22`, or native `consumeOne`/`incrementOne`.

A PostgreSQL adapter for **Prisma 8.0.0-rc.29** and **Better Auth ^1.4.19** (see [Better Auth compatibility](#better-auth-compatibility)), based on the behavior of Better Auth's Prisma 7 adapter. Uses Prisma 8's contract-driven ORM, including extension codecs, instead of the legacy Prisma Client API.

Supports CRUD, filtering, selections, pagination, ordering, transactions, joins, numeric/UUID identifiers, and additional fields. PostgreSQL is the supported target; this package does not implement the separate MongoDB API or claim SQLite/MySQL support.

### Install

```sh
pnpm add better-auth-prisma-orm better-auth @better-auth/core @prisma/orm-postgres@8.0.0-rc.29 @prisma/orm-framework@8.0.0-rc.29 @prisma/orm-family-sql@8.0.0-rc.29 @prisma/orm-target-postgres@8.0.0-rc.29 @prisma/orm-toolchain@8.0.0-rc.29 temporal-polyfill
```

Prisma RC versions are pinned because their query and generated-type APIs change between releases. The adapter does not create a database connection or close your client; pass your application's existing client with its runtime extensions registered.

```ts
// auth.ts
import "temporal-polyfill/global"; // Required by Prisma DateTime codecs on runtimes without Temporal.
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth-prisma-orm";
import { db } from "./prisma/db";

export const auth = betterAuth({
  database: prismaAdapter(db),
  emailAndPassword: { enabled: true },
});
```

Both `prismaAdapter` and `prisma8Adapter` name the same factory. This adapter does not currently support Better Auth CLI emission. Author and emit your `contract.prisma`, then provision it using Prisma's normal database/migration workflow.

A complete test contract containing the four authentication models is in [test/fixtures/contract.prisma](test/fixtures/contract.prisma).

### Names and defaults

| Setting | Default | Behavior |
| --- | --- | --- |
| `provider` | `"postgresql"` | PostgreSQL contract required. |
| `usePlural` | `false` | Same as the original adapter. When enabled, Better Auth appends `s`, including to custom `modelName` values. |
| Model lookup | Exact, then lower-first alias | `user` resolves to contract model `user` or `User`, matching Prisma 7 delegate naming. Exact matches take precedence. No general case folding or English pluralization. |
| `namespace` | Unspecified | Search contract namespaces; reject ambiguous model names. |
| `models` | Unspecified | Map a resolved Better Auth name to an exact contract model name or `{ namespace, model }`. |
| `transaction` | `false` | Same as the original adapter. Enable to bind Better Auth transaction callbacks to Prisma transactions. |
| `debugLogs` | `false` | Better Auth adapter logging. |

`user.modelName`, `session.modelName`, plugin model names, built-in `fields` mappings, and additional-field `fieldName` mappings remain Better Auth options. They refer to **Prisma model and model-field names**. Prisma itself resolves storage names from `@@map` and `@map`; SQL table capitalization is not guessed by the adapter.

```ts
betterAuth({
  database: prismaAdapter(db, {
    namespace: "auth",
    usePlural: true,
    transaction: true,
    models: {
      persons: { namespace: "auth", model: "AuthPerson" },
      sessions: "LoginSession",
    },
  }),
  user: {
    modelName: "person", // becomes "persons" with usePlural
    fields: { name: "displayName" },
    additionalFields: {
      profile: { type: "json", fieldName: "profileData" },
    },
  },
});
```

Explicit `models` mappings are exact: a misspelling fails rather than silently falling back. The same resolution applies inside transactions and joins. Joins use Better Auth's foreign-key metadata and separate ORM queries, so they do not require guessed Prisma relation-property names. They are not single-statement SQL joins; use a suitable transaction/isolation strategy if your application needs a consistent snapshot across those reads.


## Additional fields and extensions

Declare additional fields in both the Prisma contract and Better Auth. The adapter passes their values through Prisma's ORM so the configured codec handles encoding and decoding. It does not JSON-stringify, clone nested values, or deserialize extension fields itself. Nullable fields, arrays, enums, branded values, and structured JSON retain their Prisma codec behavior.

### Example: Zod extension

For example, you can use [the Zod extension](https://github.com/ryangarber/prisma-orm-extension-zod) for typed `additionalFields`:

Assuming you already have a Zod schema called `Profile` in your `User` model:

```ts
// prisma/schemas.ts
import { z } from "zod";

export const Profile = z.object({
  name: z.string(),
  age: z.string().transform(Number),
});
```

```prisma

model User {
  ...
  profile  zod.Profile
}
```

#### Server-side

You must use `type: "json"`. Better Auth treats this as generic record, allowing you to wrap the field with `prismaUserFields`:

```ts
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth-prisma-orm";
import { prismaUserFields } from "better-auth-prisma-orm/client";
import type { Contract } from "./prisma/contract";
import { db } from "./prisma/db";

export const userFields = prismaUserFields<Contract, "public", "User">()({
  profile: { type: "json", required: true },
});

export const auth = userFields.inferAuth(betterAuth({
  database: prismaAdapter(db),
  emailAndPassword: { enabled: true },
  user: { additionalFields: userFields.additionalFields },
}));

const result = await auth.api.signUpEmail({
  body: {
    email: "ada@example.com",
    name: "Ada",
    password: "a sufficiently long password",
    profile: { name: "Ada", age: "36" }, // Write input: string.
  },
});
// result.user.profile.age is number.

type User = typeof auth.$Infer.Session.user; // User["profile"] is { name: string; age: number }.
```

This types `signUpEmail` and `updateUser` bodies, full user objects returned by server endpoints, and `auth.$Infer.Session.user`.
It returns the same auth object at runtime, and checks that its `additionalFields` object was installed on that instance.

#### Client-side

Import the runtime-free, browser-safe `/client` wrapper and import your `userFields` as a type for the same typed fields on the client:

```ts
import { createAuthClient } from "better-auth/client";
import { inferAdditionalFields } from "better-auth/client/plugins";
import { inferAuthClient } from "better-auth-prisma-orm/client";
import type { auth, userFields } from "./auth";

export const authClient = inferAuthClient<typeof userFields>()(createAuthClient({
  plugins: [inferAdditionalFields<typeof auth>()],
}));

await authClient.signUp.email({
  email: "ada@example.com",
  name: "Ada",
  password: "a sufficiently long password",
  profile: { name: "Ada", age: "36" },
});
const session = await authClient.getSession();
session.data?.user.profile.age; // age is number
```

This preserves codec input/output types on signup, updates, session results, and `$Infer.Session`.

> Note that these helpers do not change Better Auth's hook/context types or plugin-defined input bodies, nor do they change how the fields are serialized.
> This means that fields that are not supported in basic JSON requests (`bigint`, `Map`, etc.) may not deserialize the way you expect.

## Better Auth compatibility

The peer range is `^1.4.19`. CI runs the full suite against the floor and newest patch of each supported minor (`1.4.19`, `~1.4`, `~1.5`, `~1.6`, `1.7.0`, `latest`), plus the `beta` dist-tag as a non-blocking early warning.

| Better Auth | Status |
| --- | --- |
| < 1.4.19 | Unsupported: no `createAdapterFactory` before 1.4.6, and no `findMany` `select` before 1.4.19. |
| 1.4.19 – 1.5.x | Supported. Case-insensitive filters (`mode`) and `consumeOne`/`incrementOne` don't exist in Better Auth yet. |
| 1.6.x | Supported. Case-insensitive filters are available. Joins are enabled with `experimental.joins`. |
| ≥ 1.7.0 | Supported. Better Auth uses the adapter's native `consumeOne`/`incrementOne`. Joins are enabled with `advanced.database.joins`. Better Auth 1.7.0–1.7.2 also require an `issuer` field on `Account`, which later releases dropped. |

Tests for features that Better Auth adds within the range are skipped on versions that predate them.

## Technical details

The adapter tries to match the official Prisma 7 adapter exactly:

- Equality, inequality, comparisons, `in`/`not_in`, and string contains/prefix/suffix filters are supported. Case-insensitive string filters use database `lower(...)`; LIKE wildcard characters are escaped as literals.
- AND conditions are combined with the OR group, matching the original adapter. Null list members are removed; an empty `in` matches nothing and an empty `not_in` matches everything.
- Operations use Prisma's codec-aware predicates. A codec must advertise the comparison/order traits needed by a query. Codec, database, and constraint errors propagate.
- Single-row updates/deletes affect at most one match. Missing updates return `null`; missing deletes are no-ops. Better Auth guards empty single-row mutation predicates.
- Bulk updates/deletes use affected-row counts.
- `consumeOne` and `incrementOne` are implemented natively. Prisma's ORM can't express `SET n = n + $delta`, and its single-row update/delete don't re-check the predicate, so each call locks the first matching row with `SELECT ... FOR UPDATE` and then deletes or updates it by id in the same transaction. That's the current transaction if Better Auth's callback is running inside one; otherwise the adapter opens one, whatever the `transaction` option is set to. Concurrent callers wait on the lock, then PostgreSQL re-checks their predicate against the committed row, so exactly one consumer gets the row and a guard like `remaining > 0` holds. A racer that loses gets `null`; it doesn't move on to another matching row. Missing counters count as `0`.
- Built-in PostgreSQL `DateTime`/Temporal and date-string codecs are adapted on Better Auth `date` fields to/from JavaScript `Date`, including filters. Timestamp-without-time-zone values are treated as UTC. Custom extension codecs are not converted.

## Development and verification

```sh
pnpm install
pnpm typecheck  # Includes the generated Prisma declarations, with skipLibCheck disabled.
pnpm lint
pnpm build
pnpm test

# Explicit opt-in; creates a unique ba_test_* schema and drops it in finally/afterAll.
ADAPTER_TEST_DATABASE_URL=postgresql://localhost:5432/postgres pnpm test

# Run against another Better Auth version (exact, range or dist-tag). Modifies package.json
# and the lockfile, so revert afterwards.
node .github/scripts/use-better-auth.mjs ~1.5
```

Live tests require PostgreSQL and `psql`. They emit the fixture contract, provision isolated tables, exercise real codecs and Better Auth, and clean up their schema. They cover storage names, mappings, rich values, different input/output types, date conversion, filtering, pagination, joins, rollback, concurrent consumption/increments, and signup/session/update. They do not test Prisma migrations or production contract signing; the isolated fixture runtime disables contract-signature verification.

The ordinary project check retains `skipLibCheck: true` because Better Auth's published declarations fail under `skipLibCheck: false` (`@better-auth/core` references `bun:sqlite`, and `better-auth` has incompatibilities with `exactOptionalPropertyTypes: true`). The separate contract check validates all generated Prisma field maps and their dependencies with `skipLibCheck: false`, the adapter's dynamic `Query` and `Field` boundaries are constrained against Prisma's `Collection` and `ComparisonMethods` types, and the type tests assert concrete input/output types and rejected invalid inputs.

Regenerate the committed type fixture with `node test/fixtures/emit.ts`. Generated files should not be edited manually.
