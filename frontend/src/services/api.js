import axios from 'axios';

const apiBaseURL =
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.PROD ? '/api' : 'http://localhost:3000/api');

const api = axios.create({
  baseURL: apiBaseURL,
  withCredentials: true, // Important: Sends HTTP-only cookies with requests
});

// Response interceptor to handle 401 Unauthorized globally
api.interceptors.response.use(
  (response) => {
    return response;
  },
  (error) => {
    const isLoginEndpoint = error.config && error.config.url && error.config.url.includes('/auth/login');
    if (error.response && error.response.status === 401 && !isLoginEndpoint) {
      if (window.location.pathname !== '/login') {
        console.warn('Unauthorized access. Please login again.');
        localStorage.removeItem('user');
        window.location.href = '/login'; 
      }
    }
    return Promise.reject(error);
  }
);

export default api;
