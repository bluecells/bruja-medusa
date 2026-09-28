import type {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import type { StoreUpdatePaymentPreferenceType } from "./validators"

const METADATA_KEY = "preferred_payment_provider"

/**
 * GET/PUT /store/customers/me/payment-preference
 *
 * Lets a logged-in customer remember which payment method (`stripe` or
 * `bank_transfer`) the checkout should preselect next time. Stored as a
 * single key in the native Customer.metadata column — no new module or
 * migration needed, per the existing convention of using metadata for
 * small customer-scoped preferences.
 *
 * Auth: both routes live under /store/customers/me/*, which Medusa's own
 * native middleware already authenticates for every method (see
 * node_modules/@medusajs/medusa/dist/api/store/customers/middlewares.js's
 * `ALL /store/customers/me*` entry) — this project's middlewares.ts only
 * needs to add entries for routes *outside* that native tree (like
 * /store/customers/convert-guest). req.auth_context.actor_id is therefore
 * always the authenticated customer's own id here; there is no id in the
 * URL or body a caller could substitute to reach another customer.
 *
 * This preference is never treated as proof of payment or an authorization
 * of any kind — it only pre-selects a radio button in the storefront's
 * checkout.
 */
export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
): Promise<void> => {
  const customerModuleService = req.scope.resolve(Modules.CUSTOMER)
  const customer = await customerModuleService.retrieveCustomer(
    req.auth_context.actor_id,
    { select: ["id", "metadata"] }
  )

  const provider = customer.metadata?.[METADATA_KEY]

  res.status(200).json({
    provider: provider === "stripe" || provider === "bank_transfer" ? provider : null,
  })
}

export const PUT = async (
  req: AuthenticatedMedusaRequest<StoreUpdatePaymentPreferenceType>,
  res: MedusaResponse
): Promise<void> => {
  const customerModuleService = req.scope.resolve(Modules.CUSTOMER)
  const customerId = req.auth_context.actor_id

  const existing = await customerModuleService.retrieveCustomer(customerId, {
    select: ["id", "metadata"],
  })

  const customer = await customerModuleService.updateCustomers(customerId, {
    metadata: {
      ...existing.metadata,
      [METADATA_KEY]: req.validatedBody.provider,
    },
  })

  res.status(200).json({
    provider: customer.metadata?.[METADATA_KEY] as "stripe" | "bank_transfer",
  })
}
