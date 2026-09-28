import { MedusaError, Modules } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  when,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import {
  authorizePaymentSessionForOrderWorkflow,
  useQueryGraphStep,
} from "@medusajs/medusa/core-flows"

export type ConfirmBankTransferWorkflowInput = {
  orderId: string
}

const BANK_TRANSFER_IDENTIFIER = "bank_transfer"

const getPendingBankTransferSessionStepId =
  "get-pending-bank-transfer-session"

/**
 * Looks up the order's bank-transfer payment session and validates it's in
 * a state an admin can actually confirm. Kept as one step (rather than
 * spread across the workflow body) so every failure path throws the same
 * kind of error the confirm route can translate into an HTTP status.
 */
const getPendingBankTransferSessionStep = createStep(
  getPendingBankTransferSessionStepId,
  async (
    input: {
      order: {
        id: string
        payment_status: string
        payment_collections?: Array<{
          payment_sessions?: Array<{
            id: string
            provider_id: string
            status: string
            data: Record<string, unknown>
          }>
        }>
      }
    },
    { container }
  ) => {
    const { order } = input

    const session = order.payment_collections
      ?.flatMap((collection) => collection.payment_sessions ?? [])
      .find((s) => s.provider_id.startsWith(`pp_${BANK_TRANSFER_IDENTIFIER}_`))

    if (!session) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Order ${order.id} does not use the bank transfer payment method.`
      )
    }

    if (order.payment_status === "captured" || order.payment_status === "authorized") {
      return new StepResponse({ session, alreadyConfirmed: true })
    }

    if (session.status === "authorized" || session.status === "captured") {
      return new StepResponse({ session, alreadyConfirmed: true })
    }

    if (session.status !== "pending_authorization") {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Order ${order.id}'s bank transfer session is in an unexpected state (${session.status}) and cannot be confirmed.`
      )
    }

    const paymentModuleService = container.resolve(Modules.PAYMENT)
    await paymentModuleService.updatePaymentSession({
      id: session.id,
      amount: (session as unknown as { amount: number }).amount,
      currency_code: (session as unknown as { currency_code: string })
        .currency_code,
      data: {
        ...session.data,
        confirmed_at: new Date().toISOString(),
      },
    })

    return new StepResponse({ session, alreadyConfirmed: false })
  }
)

export const confirmBankTransferWorkflowId = "confirm-bank-transfer"

/**
 * Manually confirms receipt of a bank transfer for an order, driven by an
 * admin action (POST /admin/orders/:id/bank-transfer/confirm). Reuses
 * Medusa's own authorizePaymentSessionForOrderWorkflow for the actual
 * authorization — this workflow's only job is finding the right pending
 * bank-transfer session on the order, flagging it confirmed (so the
 * provider's authorizePayment returns "authorized" instead of
 * "pending_authorization" the second time it's called), and being a no-op
 * if the order was already paid.
 */
export const confirmBankTransferWorkflow = createWorkflow(
  confirmBankTransferWorkflowId,
  (input: ConfirmBankTransferWorkflowInput) => {
    const { data: orders } = useQueryGraphStep({
      entity: "order",
      fields: [
        "id",
        "payment_status",
        "payment_collections.payment_sessions.id",
        "payment_collections.payment_sessions.provider_id",
        "payment_collections.payment_sessions.status",
        "payment_collections.payment_sessions.data",
        "payment_collections.payment_sessions.amount",
        "payment_collections.payment_sessions.currency_code",
      ],
      filters: { id: input.orderId },
      options: { throwIfKeyNotFound: true, isList: false },
    }).config({ name: "get-order" })

    const { session, alreadyConfirmed } = getPendingBankTransferSessionStep({
      order: orders as unknown as {
        id: string
        payment_status: string
        payment_collections?: Array<{
          payment_sessions?: Array<{
            id: string
            provider_id: string
            status: string
            data: Record<string, unknown>
          }>
        }>
      },
    })

    const payment = when(
      "authorize-confirmed-session",
      { alreadyConfirmed },
      ({ alreadyConfirmed }) => !alreadyConfirmed
    ).then(() => {
      const paymentSessionId = transform(
        { session },
        ({ session }) => session.id
      )
      return authorizePaymentSessionForOrderWorkflow.runAsStep({
        input: { payment_session_id: paymentSessionId },
      })
    })

    return new WorkflowResponse({
      already_confirmed: alreadyConfirmed,
      payment,
    })
  }
)
