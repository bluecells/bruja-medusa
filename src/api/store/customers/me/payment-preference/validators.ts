import { z } from "@medusajs/framework/zod"

export const StoreUpdatePaymentPreference = z.object({
  provider: z.enum(["stripe", "bank_transfer"]),
})

export type StoreUpdatePaymentPreferenceType = z.infer<
  typeof StoreUpdatePaymentPreference
>
