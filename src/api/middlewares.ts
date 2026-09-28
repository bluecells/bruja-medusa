import { authenticate, defineMiddlewares, validateAndTransformBody } from "@medusajs/framework/http"
import { StoreConvertGuestToCustomer } from "./store/customers/convert-guest/validators"
import { StoreUpdatePaymentPreference } from "./store/customers/me/payment-preference/validators"

export default defineMiddlewares({
  routes: [
    {
      method: ["POST"],
      matcher: "/store/customers/convert-guest",
      middlewares: [
        // Same middleware, same options, as the native POST
        // /store/customers route (node_modules/@medusajs/medusa/dist/api/
        // store/customers/middlewares.js) — allowUnregistered lets a
        // request through on a *registration* JWT (auth_identity_id set,
        // actor_id not yet), which is exactly the token
        // sdk.auth.register()/sdk.auth.login() hands the storefront.
        authenticate("customer", ["session", "bearer"], {
          allowUnregistered: true,
        }),
        validateAndTransformBody(StoreConvertGuestToCustomer),
      ],
    },
    {
      // Auth itself is already covered by Medusa's native
      // `ALL /store/customers/me*` middleware (see this route's own
      // handler for details) — this entry only adds body validation.
      method: ["PUT"],
      matcher: "/store/customers/me/payment-preference",
      middlewares: [validateAndTransformBody(StoreUpdatePaymentPreference)],
    },
  ],
})
