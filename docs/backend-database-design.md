# Backend and Database Design

This document records the approved Phase 2 design and database rules.
Authentication and initial Users and Categories APIs have since been
implemented; remaining business modules are being built incrementally.

## Modular monolith

The backend runs as one NestJS application and uses one PostgreSQL database.
Nest modules keep domain responsibilities separate without introducing
distributed services or cross-service consistency problems.

```mermaid
flowchart LR
  Auth --> Users
  Products --> Categories
  Inventory --> Products
  Orders --> Inventory
  Cart --> Products
  Cart --> Inventory
  Orders --> Cart
  Orders --> Users
  Orders --> Products
  Orders --> Payments
  Orders --> Delivery
  Admin --> Delivery
  Admin --> Payments
  Admin --> Users
  Admin --> Products
  Admin --> Categories
  Admin --> Orders
```

Payments and Delivery do not depend on Orders. Orders coordinates checkout and
delegates payment and delivery work through their module services. Admin
operations also delegate to domain services instead of implementing business
rules a second time.

| Module | Responsibility |
| --- | --- |
| Auth | Registration, login, sessions, and authorization in a later phase; uses Users for account data. |
| Users | Customer and administrator profiles, account state, and saved addresses. |
| Products | Product details, daily prices, units, availability, and images; uses Categories. |
| Inventory | Atomic stock adjustments, order reservations, and cancellation restores. |
| Categories | Product classification and category availability. |
| Cart | Persistent customer cart and cart items; checks product state through Products and Inventory. |
| Orders | Checkout orchestration, order snapshots, status transitions, cancellation, and inventory consistency. |
| Payments | Order payment records and cash-on-delivery collection state; online provider integration is deferred. |
| Delivery | Delivery status and order-address snapshots; service-area and charge policies are deferred. |
| Admin | Administrative use cases that delegate to the relevant domain services. |

Controllers handle HTTP concerns and call application services. Services own
business rules and transaction boundaries. Services are the only layer that
should access Prisma; start with Prisma-backed module services rather than
adding generic repositories for every table. Extract a module-owned repository
when query complexity or a real testing boundary justifies it.

Organize Zod schemas and request/response types with their owning module.
Reusable infrastructure such as Prisma access, configuration, and shared
validation helpers belongs in common infrastructure modules, not in domain
modules. Avoid circular dependencies. The backend uses Jest for unit and
integration tests.

## Database relationship diagram

```mermaid
erDiagram
  User ||--o{ Address : saves
  User ||--o| Cart : owns
  User ||--o{ Order : places
  Category ||--o{ Product : classifies
  Product ||--o{ ProductImage : has
  Cart ||--o{ CartItem : contains
  Product ||--o{ CartItem : referenced_by
  Order ||--|{ OrderItem : contains
  Product ||--o{ OrderItem : referenced_by
  Order ||--o{ Payment : records
  Order ||--o| Delivery : has
```

The diagram corresponds to the models in
[schema.prisma](../server/prisma/schema.prisma).

## Relationship and lifecycle decisions

- Each product belongs to exactly one category; a category can have many
  products.
- Each user has at most one persistent cart. A cart contains at most one line
  for a given product.
- An order keeps product name, unit, quantity, unit price, and line total as a
  snapshot. Later catalog edits therefore do not rewrite the order's item
  details.
- An order can have multiple payment attempts or records, and has at most one
  delivery record.
- Delivery stores a copy of the recipient and address fields. Editing or
  removing a saved address later does not change delivery history.
- Product and category availability are represented by status/active fields
  rather than deleting catalog records. Orders, order items, payments, and
  deliveries are retained; their foreign keys restrict deletion of referenced
  records.
- Public category reads include active categories only. Administrators
  deactivate categories by setting `isActive` to false, preserving product
  references instead of deleting the category row.
- Public product reads include active and temporarily unavailable products in
  active categories, but omit archived products and stock quantities.
  Administrators can archive products without removing order history.
- Product creation starts with zero stock. Product stock is managed by the
  Inventory module, not by product catalog endpoints.
- Cart items store quantities only. Each cart read uses the latest product
  name, unit, price, image, and availability; cart prices are not snapshots.
- A product's unit is immutable after creation. Creating a replacement product
  avoids changing the meaning of existing stock, carts, and order snapshots.
- Inventory adjustments use atomic conditional updates. Order checkout reserves
  stock through the Inventory service in the same Prisma transaction as order
  creation; eligible cancellation restores it in that order transaction.
- Inventory stores the current stock balance only. It does not keep a stock
  movement ledger; add one if reconciliation or audit requirements justify it.
- Product images are uploaded directly to Cloudinary with short-lived signed
  parameters. The API verifies image ownership, media type, format, and size
  before saving the Cloudinary `publicId` and secure URL. Cloudinary secrets
  remain server-side.
- `Product.stockQuantity` is the current stock balance, not an audit ledger.
  Add a stock-movement history only if operational reconciliation requires it.

## Integrity and business rules

### Enforced by PostgreSQL

- Primary keys are UUIDs; foreign keys protect all declared relationships.
- Phone, optional email, category slug, order number, and non-null provider
  reference values are unique. A unique nullable email allows multiple users
  without email addresses in PostgreSQL.
- Unique constraints enforce one cart per user, one product per cart, one
  delivery per order, and one image ordering position per product.
- Monetary values use fixed-precision `Decimal`, not floating-point values.
  Quantities and stock use `Decimal(12,3)` to support fractional weights.
- Timestamps use `TIMESTAMPTZ`; important lookup paths have explicit indexes.
- Check constraints reject non-positive product prices, cart/order quantities,
  order-item prices, and payment amounts; negative stock and delivery charges;
  negative image sort positions; and fractional piece or bunch quantities in
  order items. Order line totals may be zero to allow for rounding.

## Products API

- `GET /products` and `GET /products/:id` are public and return only products
  in active categories. Listing supports search, category/unit/price filters,
  pagination, and sorting.
- `GET /products/admin` and `GET /products/admin/:id` require the ADMIN role
  and include stock quantities.
- `POST /products` and `PATCH /products/:id` require the ADMIN role. Catalog
  updates cannot set stock; new products start at zero stock.
- Admin image routes issue signed upload parameters, associate verified
  Cloudinary uploads, update image alt text/order, and delete remote images.
  Configure `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`,
  `CLOUDINARY_API_SECRET`, and `CLOUDINARY_UPLOAD_PRESET` together in the
  server's private environment. The upload preset should require signed
  uploads and enforce the image formats and size limit configured for the
  application.

## Inventory API

- `GET /inventory/products/:productId` requires ADMIN and returns the product's
  current stock balance.
- `PATCH /inventory/products/:productId/adjustment` requires ADMIN and accepts
  a signed decimal `delta`. Positive values add stock; negative values remove
  stock. Updates are atomic, cannot make stock negative, and whole-item units
  (`PIECE` and `BUNCH`) reject fractional changes.
- Order services use `InventoryService.reserveStock` and
  `InventoryService.restoreStock` with their existing Prisma transaction
  client. Reservations require an active product, active category, and enough
  stock; failures abort the surrounding transaction.

## Cart API

- `GET /cart` returns the signed-in customer's cart with current product data
  and current-price subtotals. Unavailable items remain visible with an
  availability reason so the customer can remove them.
- `POST /cart/items`, `PATCH /cart/items/:itemId`, `DELETE /cart/items/:itemId`,
  and `DELETE /cart` require the CUSTOMER role. Every item lookup and mutation
  is scoped to the authenticated user's cart.
- Adding or updating validates current product/category availability, unit
  quantity rules, and current stock. Cart changes use serializable
  transactions; checkout still revalidates and reserves stock atomically.
- The client never submits product prices or cart totals. Checkout recalculates
  from current product prices; displayed subtotals round each line to two
  decimal places using half-up rounding.

## Orders API

- `POST /orders` requires CUSTOMER, an owned `addressId`, and a UUID
  `Idempotency-Key` header. The API supports cash on delivery only, currently
  sets the delivery fee to ₹0, snapshots the saved address, and clears the cart
  after a successful checkout.
- Checkout is one serializable transaction: it re-reads the cart and address,
  uses current product prices and names, validates whole-unit quantities and
  availability, reserves stock conditionally, creates order/item/payment/
  delivery snapshots, and clears cart items.
- Reusing the same key and request returns the original order; reusing the key
  with different checkout input conflicts. Generate a fresh UUID key for each
  new checkout attempt.
- Customers can list and read only their own orders and cancel through
  `POST /orders/:orderId/cancel` while the order is pending, confirmed, or
  preparing. Cancellation restores stock in the same transaction, marks the
  pending COD payment and delivery cancelled, and cannot be repeated or used
  after dispatch.
- Admins can list/read all orders and advance valid states through
  `PATCH /orders/admin/:orderId/status`. Legal transitions are pending to
  confirmed/cancelled, confirmed to preparing/cancelled, preparing to
  out-for-delivery/cancelled, and out-for-delivery to delivered.

## Payments API

- Orders create one pending `CASH_ON_DELIVERY` payment in the checkout
  transaction. Payment amounts come from the server-calculated order total;
  clients cannot create or change payment amounts.
- `GET /payments/orders/:orderId` requires CUSTOMER and checks order ownership.
  `GET /payments/admin/orders/:orderId` requires ADMIN.
- `POST /payments/admin/orders/:orderId/cod-collection` requires ADMIN and
  records collection only after dispatch, transitioning a pending COD payment
  to paid with a server timestamp. Repeating collection or collecting before
  dispatch conflicts.
- Cancelling an eligible order changes its pending COD payment to CANCELLED
  in the same transaction as stock restoration and order cancellation.
- Online payment initiation, provider callbacks, refunds, and UPI are not
  implemented in this phase.

## Delivery API

- Orders create a delivery record with an immutable snapshot of the selected
  saved address. The initial delivery charge remains INR 0; service-area rules
  and delivery charges are deferred.
- `GET /delivery/orders/:orderId` requires CUSTOMER and checks order ownership.
  `GET /delivery/admin/orders/:orderId` and paginated `GET /delivery/admin`
  require ADMIN.
- `PATCH /delivery/admin/orders/:orderId/status` requires ADMIN and validates
  delivery transitions: pending to assigned, assigned to out-for-delivery or
  failed, out-for-delivery to delivered or failed, and failed back to assigned
  for retries. Delivered and cancelled deliveries are terminal.
- Dispatch and completion go through Orders' transition rules and update order
  and delivery state in the same transaction. Delivery cancellation is
  performed through order cancellation, which also restores inventory and
  cancels the pending COD payment.
- This version tracks delivery status and the address snapshot only; it does
  not assign drivers or store courier/provider data.

## Admin API

- `GET /admin/dashboard` requires ADMIN and aggregates customer account
  activity, product/category states, order/delivery states, and pending COD
  count/amount. It uses current totals rather than time-zone-dependent daily
  metrics.
- `GET /admin/customers` requires ADMIN and supports name/email/phone search,
  active-state filtering, and pagination. `GET /admin/customers/:customerId`
  returns the profile, saved addresses, and order count without authentication
  credentials.
- Product, category, inventory, order, payment, and delivery writes remain in
  their domain modules; the Admin module does not duplicate those rules.

### Enforced by application services

- Only active, available products with sufficient stock can be checked out.
- Piece and bunch quantities must be whole numbers in both cart and order
  flows. The database can check order-item units directly; it cannot check a
  cart item's quantity against the unit on its related product with a normal
  row-level constraint. The cart service must validate this.
- Cart prices are not trusted as order prices. Checkout reads the current
  product price and stores it in the order-item snapshot.
- The order subtotal, line totals, total, and delivery charge must agree.
  These are cross-row/calculated invariants and are validated while creating
  the order transactionally.
- The initial Orders policy accepts any customer-owned saved address with a
  ₹0 delivery fee. A postal-code service area and delivery charges are not
  enforced until the Delivery module introduces configured rules.
- Order and payment status transitions must be validated; cancellation must
  restore stock at most once.

## Checkout transaction requirements

Checkout must be one database transaction. In that transaction, re-read the
cart and product state, validate quantities, reserve or
decrement stock with a conditional database update that succeeds only when
enough stock remains, and create the order, item snapshots, payment record,
delivery snapshot, and cart changes. If any product cannot be reserved or any
insert fails, roll back the entire transaction so the customer cannot receive
an order with partially updated stock.

Cancellation must also use a transaction and a valid status transition so stock
is restored once, not on repeated cancellation requests. Keep payment-provider
network calls outside the database transaction; persist their results in a
separate step. Checkout retry/idempotency behavior must be designed before
exposing a public checkout API. The current API enforces this with a
per-customer UUID idempotency key and a hash of the address and note input.

## Migration workflow

The initial migration is
[20261220144000_initial_schema](../server/prisma/migrations/20261220144000_initial_schema/migration.sql).
Use `npx prisma migrate dev` for local development and
`npx prisma migrate deploy` for deployment. Keep database credentials in
environment configuration and never commit `.env` files.
