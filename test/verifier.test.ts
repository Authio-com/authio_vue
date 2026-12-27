// @vitest-environment node
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createVerifier } from "../src/jwt";

const b64 = (v: ArrayBuffer | string) =>
  Buffer.from(typeof v === "string" ? v : new Uint8Array(v)).toString("base64url");

async function signedToken(issuer: string) {
  const pair = (await crypto.subtle.generateKey("Ed25519", true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const now = Math.floor(Date.now() / 1000);
  const input = [
    b64(JSON.stringify({ alg: "EdDSA", kid: "k1", typ: "JWT" })),
    b64(JSON.stringify({ sub: "user_1", iss: issuer, aud: "authio", iat: now, exp: now + 300 })),
  ].join(".");
  const sig = await crypto.subtle.sign("Ed25519", pair.privateKey, Buffer.from(input));
  return {
    token: `${input}.${b64(sig)}`,
    jwks: { keys: [{ kty: "OKP", crv: "Ed25519", kid: "k1", alg: "EdDSA", use: "sig", x: jwk.x }] },
  };
}

describe("createVerifier defaults", () => {
  let server: Server | undefined;
  afterEach(() => server?.close());

  async function verify(issuer: string) {
    const { token, jwks } = await signedToken(issuer);
    server = createServer((_req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(jwks));
    });
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
    const { port } = server.address() as AddressInfo;
    return createVerifier({ apiUrl: `http://127.0.0.1:${port}` }).verify(token);
  }

  it("accepts a token from the production issuer", async () => {
    await expect(verify("https://identity.authio.com")).resolves.toMatchObject({ sub: "user_1" });
  });

  it("rejects a token from any other issuer", async () => {
    await expect(verify("https://api.authio.com")).rejects.toThrow(/iss/);
  });
});
