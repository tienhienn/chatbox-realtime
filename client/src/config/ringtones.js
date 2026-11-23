/**
 * Cấu hình tập trung danh sách nhạc chuông cuộc gọi đến cho ChatWeb.
 * Các file được đặt trong client/public/sounds/ringtones/ và chỉ tải khi người dùng chọn hoặc nghe thử (lazy).
 */
export const DEFAULT_RINGTONE_ID = 'e-la-khong-the';

export const RINGTONES = [
  {
    id: 'e-la-khong-the',
    name: 'E Là Không Thể',
    file: '/sounds/ringtones/E-la-khong-the_tainhacchuong.org.mp3',
    durationHint: '~30s',
    sizeKb: 349,
    isDefault: true,
  },
  {
    id: 'da-khuc-saxophone',
    name: 'Dạ Khúc Saxophone',
    file: '/sounds/ringtones/Da-khuc-saxophone_tainhacchuong.org.mp3',
    durationHint: '~45s',
    sizeKb: 1046,
    isDefault: false,
  },
  {
    id: 'fantastic-baby',
    name: 'Fantastic Baby',
    file: '/sounds/ringtones/Fantastic-baby_tainhacchuong.org.mp3',
    durationHint: '~25s',
    sizeKb: 321,
    isDefault: false,
  },
  {
    id: 'het-tinh-can-nghia-remix',
    name: 'Hết Tình Cạn Nghĩa (Remix)',
    file: '/sounds/ringtones/het-tinh-can-nghia-remix-quang-kiet.mp3',
    durationHint: '~30s',
    sizeKb: 460,
    isDefault: false,
  },
  {
    id: 'lo-thuong-nhau-roi',
    name: 'Lỡ Thương Nhau Rồi',
    file: '/sounds/ringtones/lo-thuong-nhau-roi-duong-hong-loan-huynh-nguyen-cong-bang.mp3',
    durationHint: '~30s',
    sizeKb: 396,
    isDefault: false,
  },
  {
    id: 'luu-nien-remix',
    name: 'Lưu Niên (Remix)',
    file: '/sounds/ringtones/luu-nien-remix-jack-NhacChuong123.Com.mp3',
    durationHint: '~40s',
    sizeKb: 919,
    isDefault: false,
  },
  {
    id: 'bao-thuc-quan-doi',
    name: 'Nhạc Chuông Báo Thức Quân Đội',
    file: '/sounds/ringtones/Nhac-Chuong-Bao-Thuc-Trong-Quan-Doi.mp3',
    durationHint: '~30s',
    sizeKb: 451,
    isDefault: false,
  },
  {
    id: 'tay-du-ky',
    name: 'Tây Du Ký',
    file: '/sounds/ringtones/tayduky.mp3',
    durationHint: '~30s',
    sizeKb: 469,
    isDefault: false,
  },
];

export const RINGTONE_ID_SET = new Set(RINGTONES.map((r) => r.id));

export function getRingtoneById(ringtoneId) {
  return (
    RINGTONES.find((r) => r.id === ringtoneId) ||
    RINGTONES.find((r) => r.isDefault) ||
    RINGTONES[0]
  );
}
