import { google } from "googleapis";
import { Readable } from "stream";

export const uploadToGoogleDrive = async (fileBuffer: Buffer, fileName: string, folderId?: string) => {
  let auth: any;
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_REFRESH_TOKEN;
  
  if (clientId && clientSecret && refreshToken) {
    // 1. Usar OAuth 2.0 (Cuenta personal Gmail - Sin límites de Service Account)
    const oauth2Client = new google.auth.OAuth2(
      clientId,
      clientSecret,
      "https://developers.google.com/oauthplayground"
    );
    oauth2Client.setCredentials({ refresh_token: refreshToken });
    auth = oauth2Client;
  } else {
    // 2. Usar Service Account (Requiere carpeta compartida en Workspace o GCS)
    auth = new google.auth.GoogleAuth({
      scopes: ["https://www.googleapis.com/auth/drive.file"],
    });
  }

  const drive = google.drive({ version: "v3", auth });
  
  const fileMetadata = {
    name: fileName,
    parents: folderId ? [folderId] : undefined,
  };
  
  const media = {
    mimeType: "image/webp", // This can be generalized later if needed
    body: Readable.from(fileBuffer),
  };
  
  const response = await drive.files.create({
    requestBody: fileMetadata,
    media: media,
    fields: "id, webViewLink",
  });
  
  if (!response.data.id || !response.data.webViewLink) {
    throw new Error("Failed to upload to Google Drive");
  }

  // To make the file readable by anyone with the link:
  await drive.permissions.create({
    fileId: response.data.id,
    requestBody: {
      role: "reader",
      type: "anyone",
    },
  });
  
  return {
    url: response.data.webViewLink,
    filePath: response.data.id,
  };
};
