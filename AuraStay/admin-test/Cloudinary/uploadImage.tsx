const CLOUD_NAME = "q1boc21b";
const UPLOAD_PRESET = "aurastay_uploads";

export const uploadImage = async (imageUri: string) => {
  try {
    const formData = new FormData();

    formData.append("file", {
      uri: imageUri,
      type: "image/jpeg",
      name: "upload.jpg",
    } as any);

    formData.append("upload_preset", UPLOAD_PRESET);

    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`,
      {
        method: "POST",
        body: formData,
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error?.message || "Upload failed");
    }

    return data.secure_url;

  } catch (error) {
    console.log("Cloudinary Upload Error:", error);
    throw error;
  }
};

/**
 * Uploads multiple local image URIs in parallel and returns their
 * hosted Cloudinary URLs in the same order. Use this for the hotel
 * registration/admin form where a hotel has several gallery photos.
 */
export const uploadImages = async (imageUris: string[]): Promise<string[]> => {
  return Promise.all(imageUris.map((uri) => uploadImage(uri)));
};