import type { ProfileType } from '@/types';

export interface ProfileInfo {
  type: ProfileType;
  label: string;
  shortLabel: string;
  description: string;
}

export const PROFILES: Record<ProfileType, ProfileInfo> = {
  protan: {
    type: 'protan',
    label: 'Protan',
    shortLabel: 'Protan',
    description:
      'Kepekaan terhadap cahaya merah berkurang. Warna merah bisa tampak lebih gelap, dan merah, hijau, oranye, serta cokelat sering terlihat mirip.',
  },
  deutan: {
    type: 'deutan',
    label: 'Deutan',
    shortLabel: 'Deutan',
    description:
      'Kepekaan terhadap cahaya hijau berkurang. Hijau, merah, cokelat, dan oranye sering terlihat mirip satu sama lain.',
  },
  tritan: {
    type: 'tritan',
    label: 'Tritan',
    shortLabel: 'Tritan',
    description:
      'Kepekaan terhadap cahaya biru berkurang. Biru dan hijau, serta kuning dan merah muda, bisa sulit dibedakan.',
  },
  normal: {
    type: 'normal',
    label: 'Tidak ada defisiensi warna yang diketahui',
    shortLabel: 'Tanpa defisiensi diketahui',
    description:
      'Kamu tidak mengetahui adanya defisiensi penglihatan warna. Berwarna tetap bisa membantu memastikan nama warna sebuah benda.',
  },
  unknown: {
    type: 'unknown',
    label: 'Belum tahu',
    shortLabel: 'Belum diatur',
    description:
      'Profil belum dipilih. Berwarna tetap menampilkan nama warna, tetapi penjelasannya belum disesuaikan dengan kebutuhanmu.',
  },
};

export const PROFILE_ORDER: ProfileType[] = ['protan', 'deutan', 'tritan', 'normal', 'unknown'];

export const PERSONAL_VARIATION_NOTE =
  'Setiap orang bisa mengalami warna secara berbeda, meskipun memiliki profil yang sama.';

export const SCREENING_DISCLAIMER =
  'Tes ini merupakan simulasi skrining awal dan bukan diagnosis medis. Untuk mengetahui kondisi penglihatan warna secara akurat, konsultasikan dengan tenaga kesehatan profesional.';
