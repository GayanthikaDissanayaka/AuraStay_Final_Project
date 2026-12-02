/**
 * Cloudinary image upload utility for AuraStay Mobile App
 * Uploads local image URI (from expo-image-picker) to Cloudinary CDN
 */

export const CLOUD_NAME = "q1boc21b";
export const UPLOAD_PRESET = "aurastay_uploads";
export const CLOUDINARY_UPLOAD_URL = `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`;

export interface CloudinaryUploadResponse {
  secure_url: string;
  public_id: string;
  format: string;
  width: number;
  height: number;
}

/**
 * Upload an image file URI to Cloudinary
 * @param imageUri Local file URI from ImagePicker
 * @returns Cloudinary secure CDN URL
 */
export async function uploadImageToCloudinary(imageUri: string): Promise<string> {
  try {
    const filename = imageUri.split('/').pop() || 'upload.jpg';
    const match = /\.(\w+)$/.exec(filename);
    const type = match ? `image/${match[1]}` : 'image/jpeg';

    const formData = new FormData();
    formData.append('file', {
      uri: imageUri,
      name: filename,
      type,
    } as any);
    formData.append('upload_preset', UPLOAD_PRESET);

    const response = await fetch(CLOUDINARY_UPLOAD_URL, {
      method: 'POST',
      body: formData,
      headers: {
        'Accept': 'application/json',
      },
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error?.message || 'Cloudinary upload failed');
    }

    return data.secure_url;
  } catch (error) {
    console.error('Cloudinary upload error:', error);
    throw error;
  }
}

/**
 * Safe image URL helper that provides reliable fallback image if url is missing/broken
 */
export const DEFAULT_HOTEL_IMAGE = 'https://images.unsplash.com/photo-1566073771259-6a8506099945?w=600';
export const DEFAULT_FOOD_IMAGE = 'https://images.unsplash.com/photo-1546833999-b9f581a1996d?w=600';
export const DEFAULT_AVATAR_IMAGE = 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=200';

export function getSafeImageUrl(url?: string | null, fallback = DEFAULT_HOTEL_IMAGE): string {
  if (!url || typeof url !== 'string' || url.trim().length === 0) {
    return fallback;
  }
  const cleanUrl = url.trim();
  if (cleanUrl.startsWith('http://') || cleanUrl.startsWith('https://')) {
    return cleanUrl;
  }
  return fallback;
}
