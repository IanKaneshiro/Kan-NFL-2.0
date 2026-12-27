import { applySchema } from "./db/apply-schema";

export async function registerNode() {
  try {
    await applySchema();
  } catch (error) {
    console.error("applySchema failed", error);
  }
}
