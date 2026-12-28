// Generates a VAPID key pair for Web Push.
//
//   npm run vapid              -> prints a public + private key
//   npm run vapid -- --secret  -> also prints a random PUSH_TRIGGER_SECRET
//
// The PUBLIC key goes in the frontend (VITE_VAPID_PUBLIC_KEY) and in the Supabase function secrets.
// The PRIVATE key goes ONLY in the Supabase function secrets. Never commit either to a file in Git.
import { randomBytes } from "node:crypto";
import webpush from "web-push";

const keys = webpush.generateVAPIDKeys();

console.log("\nVAPID keys generated. Copy them somewhere private.\n");
console.log(`Public key  (frontend + Supabase):  ${keys.publicKey}`);
console.log(`Private key (Supabase secrets ONLY): ${keys.privateKey}\n`);

if (process.argv.includes("--secret")) {
  console.log(`PUSH_TRIGGER_SECRET (GitHub + Supabase): ${randomBytes(32).toString("hex")}\n`);
}

console.log("Next steps are in docs/DEPLOYMENT.md (section 'Push notifications').\n");
