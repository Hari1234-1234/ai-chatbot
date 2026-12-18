import axiosInstance from "./axiosInstance";

export const getGoogleDriveAuthUrl = async () => {
  const response = await axiosInstance.post("/drive/oauth/connect");
  return response.data.authUrl;
};
export const searchDriveFiles = async (query) => {
  const response = await axiosInstance.post("/drive/search", { query });
  return response.data;
};

export const importDriveFile = async (fileId) => {
  const response = await axiosInstance.post("/drive/import", { fileId });
  return response.data;
};
