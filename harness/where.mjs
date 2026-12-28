// Where the lab lives, for the scripts here: harness/lab.env, which you make from harness/lab.env.example.
import { readFileSync } from "node:fs";
export const WORK = readFileSync(new URL("lab.env", import.meta.url), "utf8").match(/^W=(.*)$/m)[1];
