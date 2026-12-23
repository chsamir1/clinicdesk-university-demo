// Test environment values. Fake keys only; nothing here is a real secret.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-0123456789-abcdefghijklmnop';
process.env.LINK_SIGNING_SECRET = 'test-link-secret-0123456789-abcdefghijklmnop';
process.env.BOT_API_KEY = 'test-bot-key-0123456789';
process.env.INTERNAL_API_KEY = 'test-internal-key-0123456789';
process.env.PUBLIC_SITE_URL = 'https://clinic.example.test';
process.env.CORS_ORIGIN = 'https://clinic.example.test,https://clinicdesk-test.netlify.app';
process.env.LOG_REQUESTS = 'false';
process.env.MAIL_FROM = 'noreply@example.test';
process.env.DEMO_MODE = '';
