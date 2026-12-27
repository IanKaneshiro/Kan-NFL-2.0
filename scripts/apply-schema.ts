import "dotenv/config";
import { applySchema } from "../src/db/apply-schema";

applySchema().catch((e) => {
  console.error(e);
  process.exit(1);
});
