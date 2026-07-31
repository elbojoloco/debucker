import { S3Client } from "@aws-sdk/client-s3";
import { requireConfig } from "../db/config";

let client: S3Client | null = null;
let bucket: string | null = null;

export function resetR2Client(): void {
  client = null;
  bucket = null;
}

export async function getR2() {
  if (!client) {
    const config = requireConfig();
    client = new S3Client({
      region: config.region || "auto",
      endpoint: config.endpoint,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
      forcePathStyle: true,
    });
    bucket = config.bucket;
  }
  return { client, bucket: bucket! };
}
