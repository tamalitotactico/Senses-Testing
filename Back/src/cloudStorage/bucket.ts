import { Storage } from "@google-cloud/storage";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "../common/config";

/**
 * Acceso único al bucket de Cloud Storage.
 *
 * - Con GCS_HMAC_ACCESS_KEY y GCS_HMAC_SECRET usa la API XML compatible con S3.
 *   Sirve fuera de Google Cloud (por ejemplo, Render), donde no hay credenciales
 *   automáticas y la organización no permite crear claves JSON.
 * - Sin ellas usa las credenciales por defecto de Google (Cloud Run, o
 *   GOOGLE_APPLICATION_CREDENTIALS).
 */

export const usesLocalStorage = () =>
  env.nodeEnv !== "production" || env.BUCKET_NAME === "placeholder_bucket";

interface BucketDriver {
  putObject(path: string, body: Buffer, contentType: string, cacheControl?: string): Promise<void>;
  signedUploadUrl(path: string, contentType: string | undefined, expiresInSeconds: number): Promise<string>;
  signedReadUrl(path: string, expiresInSeconds: number): Promise<string>;
}

const createHmacDriver = (accessKeyId: string, secretAccessKey: string): BucketDriver => {
  const client = new S3Client({
    // Cloud Storage acepta "auto" como región para firmas V4 con HMAC.
    region: "auto",
    endpoint: "https://storage.googleapis.com",
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
    // Cloud Storage no admite las sumas x-amz-checksum-* que el SDK agrega por defecto.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  const Bucket = env.BUCKET_NAME;

  return {
    async putObject(path, body, contentType, cacheControl) {
      await client.send(new PutObjectCommand({
        Bucket,
        Key: path,
        Body: body,
        ContentType: contentType,
        CacheControl: cacheControl,
      }));
    },
    // Content-Type no se firma: el navegador puede enviarlo vacío (.docx sin Office).
    signedUploadUrl: (path, contentType, expiresIn) =>
      getSignedUrl(client, new PutObjectCommand({
        Bucket,
        Key: path,
        ...(contentType ? { ContentType: contentType } : {}),
      }), { expiresIn }),
    signedReadUrl: (path, expiresIn) =>
      getSignedUrl(client, new GetObjectCommand({ Bucket, Key: path }), { expiresIn }),
  };
};

const createDefaultCredentialsDriver = (): BucketDriver => {
  const bucket = new Storage().bucket(env.BUCKET_NAME);

  return {
    async putObject(path, body, contentType, cacheControl) {
      await bucket.file(path).save(body, {
        contentType,
        resumable: false,
        ...(cacheControl ? { metadata: { cacheControl } } : {}),
      });
    },
    async signedUploadUrl(path, contentType, expiresInSeconds) {
      const [url] = await bucket.file(path).getSignedUrl({
        version: "v4",
        action: "write",
        expires: Date.now() + expiresInSeconds * 1000,
        // Sin tipo no se firma Content-Type: el navegador puede subirlo sin esa cabecera.
        ...(contentType ? { contentType } : {}),
      });
      return url;
    },
    async signedReadUrl(path, expiresInSeconds) {
      const [url] = await bucket.file(path).getSignedUrl({
        version: "v4",
        action: "read",
        expires: Date.now() + expiresInSeconds * 1000,
      });
      return url;
    },
  };
};

let driver: BucketDriver | undefined;

export const bucketStorage = (): BucketDriver => {
  driver ??= env.GCS_HMAC_ACCESS_KEY && env.GCS_HMAC_SECRET
    ? createHmacDriver(env.GCS_HMAC_ACCESS_KEY, env.GCS_HMAC_SECRET)
    : createDefaultCredentialsDriver();
  return driver;
};
