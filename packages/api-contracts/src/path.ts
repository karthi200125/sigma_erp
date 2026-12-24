export const healthPath = '/api/v1/health'
export const authPaths = {
  login: '/api/v1/auth/login',
  logout: '/api/v1/auth/logout',
  refresh: '/api/v1/auth/refresh',
  me: '/api/v1/auth/me',
  changePassword: '/api/v1/auth/change-password',
} as const
