import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import {
  confirmBankTransferWorkflow,
} from "../../../../../../workflows/confirm-bank-transfer"

/**
 * POST /admin/orders/:id/bank-transfer/confirm
 *
 * Manually confirms receipt of a bank transfer for an order paid by the
 * `bank_transfer` provider (see ../../../../../../modules/bank-transfer).
 * Admin-only: every route under /admin is authenticated by Medusa's
 * framework by default (same as this project's other admin routes, e.g.
 * ../../../custom/route.ts, which adds no auth middleware of its own) —
 * a storefront customer has no admin session and can never reach this.
 *
 * Idempotent: confirmBankTransferWorkflow itself detects an
 * already-authorized/captured order or session and returns
 * `already_confirmed: true` without re-running the provider's authorize
 * logic, so calling this twice (e.g. a double click, a retried request)
 * is safe.
 */
export const POST = async (
  req: MedusaRequest,
  res: MedusaResponse
): Promise<void> => {
  const { id } = req.params

  if (!id) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Order id is required."
    )
  }

  const { result } = await confirmBankTransferWorkflow(req.scope).run({
    input: { orderId: id },
  })

  res.status(200).json({
    order_id: id,
    already_confirmed: result.already_confirmed,
    is_authorized: result.already_confirmed || !!result.payment,
  })
}
