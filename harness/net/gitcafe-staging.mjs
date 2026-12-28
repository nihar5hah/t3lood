// gitcafe.mjs's server again at GitCafe's other address, with a token from the environment.
import { made, site } from "./gitcafe.mjs";
const host = "staging.git.cafe";
export default site({ host, token: "cafe_env" });
export const lab = made({ host, bin: { cafe: new URL("../fake-cafe.cjs", import.meta.url) }, env: `CAFE_HOST=https://${host}/api CAFE_TOKEN=cafe_env` });
