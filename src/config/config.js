require('dotenv').config();

module.exports = {
  development: {
    username: process.env.ADMIN_DB_USER || 'postgres',
    password: process.env.ADMIN_DB_PASSWORD || 'password',
    database: process.env.ADMIN_DB_NAME || 'sports2_admin',
    host: process.env.ADMIN_DB_HOST || 'localhost',
    port: process.env.ADMIN_DB_PORT || 5432,
    dialect: 'postgres',
    logging: console.log
  },
  test: {
    username: process.env.ADMIN_DB_USER || 'postgres',
    password: process.env.ADMIN_DB_PASSWORD || 'password',
    database: process.env.ADMIN_DB_NAME || 'sports2_admin_test',
    host: process.env.ADMIN_DB_HOST || 'localhost',
    port: process.env.ADMIN_DB_PORT || 5432,
    dialect: 'postgres',
    logging: false
  },
  staging: {
    username: process.env.ADMIN_DB_USER || 'postgres',
    password: process.env.ADMIN_DB_PASSWORD || 'admin_secure_password_2024',
    database: process.env.ADMIN_DB_NAME || 'sports2_admin',
    host: process.env.ADMIN_DB_HOST || 'postgres',
    port: process.env.ADMIN_DB_PORT || 5432,
    dialect: 'postgres',
    logging: false,
    pool: {
      max: 10,
      min: 0,
      acquire: 30000,
      idle: 10000
    }
  },
  production: {
    username: process.env.ADMIN_DB_USER,
    password: process.env.ADMIN_DB_PASSWORD,
    database: process.env.ADMIN_DB_NAME,
    host: process.env.ADMIN_DB_HOST,
    port: process.env.ADMIN_DB_PORT || 5432,
    dialect: 'postgres',
    logging: false,
    pool: {
      max: 10,
      min: 0,
      acquire: 30000,
      idle: 10000
    }
  }
};
