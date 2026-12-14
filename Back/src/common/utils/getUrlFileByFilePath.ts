import { bucketStorage, usesLocalStorage } from "../../cloudStorage/bucket";

export const getUrlFileByFilePath = async (filePath: string) => {
  if (usesLocalStorage()) {
    return `http://localhost:5000/uploads/${filePath}`;
  }

  return bucketStorage().signedReadUrl(filePath, 60 * 60); // 60 min
};
