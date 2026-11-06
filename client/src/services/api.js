import axios from 'axios';
import { API_BASE_URL } from '../config/env';
import { getAuthToken } from '../utils/tokenStorage';

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 10000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Interceptor bảo vệ chống lặp '/api/api' và đính kèm Authorization header cho iOS Safari (ITP)
api.interceptors.request.use(
  (config) => {
    if (config.url && typeof config.url === 'string') {
      // Nếu url bắt đầu bằng '/api/' hoặc 'api/', loại bỏ tiền tố '/api' vì baseURL đã chứa sẵn '/api'
      config.url = config.url.replace(/^\/?api\//i, '/');
    }

    // Đính kèm token Bearer nếu có trong localStorage (Hỗ trợ Safari iOS khi chặn third-party cookie)
    const token = getAuthToken();
    if (token && !config.headers?.Authorization) {
      config.headers = config.headers || {};
      config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
  },
  (error) => Promise.reject(error)
);

export default api;

