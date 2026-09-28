import { AbstractPaymentProvider } from "@medusajs/framework/utils"
import { MedusaError, PaymentSessionStatus } from "@medusajs/framework/utils"
import type { Logger } from "@medusajs/framework/types"
import type {
  AuthorizePaymentInput,
  AuthorizePaymentOutput,
  CancelPaymentInput,
  CancelPaymentOutput,
  CapturePaymentInput,
  CapturePaymentOutput,
  DeletePaymentInput,
  DeletePaymentOutput,
  GetPaymentStatusInput,
  GetPaymentStatusOutput,
  InitiatePaymentInput,
  InitiatePaymentOutput,
  ProviderWebhookPayload,
  RefundPaymentInput,
  RefundPaymentOutput,
  RetrievePaymentInput,
  RetrievePaymentOutput,
  UpdatePaymentInput,
  UpdatePaymentOutput,
  WebhookActionResult,
} from "@medusajs/framework/types"

export type BankTransferOptions = {
  accountName: string
  iban: string
  bic?: string
}

type InjectedDependencies = {
  logger: Logger
}

/**
 * Fully local, offline payment provider for bank transfers ("virement
 * bancaire"). No third-party API, no secrets: `initiatePayment` only
 * generates a temporary reference for display before the order exists,
 * and `authorizePayment` stays at `pending_authorization` until an admin
 * confirms receipt of the funds out of band (see
 * ../../api/admin/orders/[id]/bank-transfer/confirm/route.ts, which drives
 * that confirmation through Medusa's own
 * authorizePaymentSessionForOrderWorkflow — calling this same method again).
 */
class BankTransferProviderService extends AbstractPaymentProvider<BankTransferOptions> {
  static identifier = "bank_transfer"

  protected logger_: Logger
  protected options_: BankTransferOptions

  constructor(container: InjectedDependencies, options: BankTransferOptions) {
    super(container, options)
    this.logger_ = container.logger
    this.options_ = options
  }

  static validateOptions(options: Record<string, unknown>): void | never {
    if (!options.accountName) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "bank_transfer provider: accountName is required (BANK_TRANSFER_ACCOUNT_NAME)."
      )
    }
    if (!options.iban) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "bank_transfer provider: iban is required (BANK_TRANSFER_IBAN)."
      )
    }
  }

  /**
   * No third-party session to open — just hand the storefront the bank
   * details plus a reference to display and put on the wire transfer.
   * The cart doesn't have an order number yet at this point, so the
   * reference is temporary (`BT-<payment session id>`-shaped once Medusa
   * assigns the session id) and the storefront swaps it for the real order
   * display_id once the order exists (see PaymentStep/ConfirmedFallbackPage
   * in the storefront).
   */
  async initiatePayment(
    input: InitiatePaymentInput
  ): Promise<InitiatePaymentOutput> {
    const reference = `BT-${Date.now().toString(36).toUpperCase()}`

    return {
      id: reference,
      status: PaymentSessionStatus.PENDING_AUTHORIZATION,
      data: {
        account_name: this.options_.accountName,
        iban: this.options_.iban,
        bic: this.options_.bic ?? null,
        amount: input.amount,
        currency_code: input.currency_code,
        reference,
      },
    }
  }

  async updatePayment(
    input: UpdatePaymentInput
  ): Promise<UpdatePaymentOutput> {
    return {
      data: {
        ...input.data,
        amount: input.amount,
        currency_code: input.currency_code,
      },
    }
  }

  /**
   * Deliberately never returns "authorized" here on its own — a bank
   * transfer can only be confirmed by an admin, out of band, once the funds
   * are actually seen in the account. This method is called twice in the
   * life of a bank-transfer payment:
   *
   * 1. When the customer places the order: no confirmation has happened
   *    yet, so it returns `pending_authorization` again. Medusa then
   *    creates the order with payment_status "awaiting" and no Payment
   *    record — exactly the asynchronous-payment behavior the abstract
   *    class documents for bank transfers.
   * 2. When an admin calls POST /admin/orders/:id/bank-transfer/confirm,
   *    which re-invokes this same method (via
   *    authorizePaymentSessionForOrderWorkflow) after flagging the session
   *    confirmed — see that route for how "confirmed" is signaled.
   */
  async authorizePayment(
    input: AuthorizePaymentInput
  ): Promise<AuthorizePaymentOutput> {
    const data = (input.data ?? {}) as Record<string, unknown>

    if (data.confirmed_at) {
      return {
        status: PaymentSessionStatus.AUTHORIZED,
        data,
      }
    }

    return {
      status: PaymentSessionStatus.PENDING_AUTHORIZATION,
      data,
    }
  }

  /**
   * Nothing to call out to — the "capture" already happened in the real
   * world (the bank received the wire transfer) before an admin ever
   * confirms it. Just echo the data back so Medusa can record the capture.
   */
  async capturePayment(
    input: CapturePaymentInput
  ): Promise<CapturePaymentOutput> {
    return { data: input.data }
  }

  async cancelPayment(
    input: CancelPaymentInput
  ): Promise<CancelPaymentOutput> {
    return { data: input.data }
  }

  async deletePayment(
    input: DeletePaymentInput
  ): Promise<DeletePaymentOutput> {
    return { data: input.data }
  }

  async refundPayment(
    input: RefundPaymentInput
  ): Promise<RefundPaymentOutput> {
    return { data: input.data }
  }

  async retrievePayment(
    input: RetrievePaymentInput
  ): Promise<RetrievePaymentOutput> {
    return { data: input.data }
  }

  async getPaymentStatus(
    input: GetPaymentStatusInput
  ): Promise<GetPaymentStatusOutput> {
    const data = (input.data ?? {}) as Record<string, unknown>
    return {
      status: data.confirmed_at
        ? PaymentSessionStatus.AUTHORIZED
        : PaymentSessionStatus.PENDING_AUTHORIZATION,
    }
  }

  /** No webhook source exists for a manual bank transfer. */
  async getWebhookActionAndData(
    _data: ProviderWebhookPayload["payload"]
  ): Promise<WebhookActionResult> {
    return { action: "not_supported" }
  }
}

export default BankTransferProviderService
