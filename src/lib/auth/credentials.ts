import { createHash, randomBytes } from "node:crypto";
import { compare, hash } from "bcryptjs";

export const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export const randomCredential = () => randomBytes(32).toString("base64url");
export const hashPassword = (password: string) => hash(password, 12);
export const verifyPassword = (password: string, hash: string) => compare(password, hash);
