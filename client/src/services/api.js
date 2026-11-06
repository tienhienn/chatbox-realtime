import axios from 'axios';
import { API_BASE_URL } from '../config/env';

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 10000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Interceptor bảo vệ chống lặp '/api/api' nếu caller truyền url có sẵn '/api'
api.interceptors.request.use(
  (config) => {
    if (config.url && typeof config.url === 'string') {
      // Nếu url bắt đầu bằng '/api/' hoặc 'api/', loại bỏ tiền tố '/api' vì baseURL đã chứa sẵn '/api'
      config.url = config.url.replace(/^\/?api\//i, '/');
    }
    return config;
  },
  (error) => Promise.reject(error)
);

export default api;

