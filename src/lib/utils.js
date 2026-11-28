import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

// Google profile photo, or a generated initials avatar as a fallback.
export function getAvatarUrl(user) {
  if (user?.photoURL) return user.photoURL;
  const name = encodeURIComponent(user?.displayName || 'User');
  return `https://ui-avatars.com/api/?name=${name}&background=random`;
}
