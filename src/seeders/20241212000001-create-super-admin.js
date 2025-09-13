'use strict';

const bcrypt = require('bcryptjs');

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // Create initial super admin user
    const hashedPassword = await bcrypt.hash('admin123!', 12);
    
    await queryInterface.bulkInsert('admin_users', [{
      email: 'admin@sports2.com',
      password: hashedPassword,
      first_name: 'Super',
      last_name: 'Admin',
      role: 'super_admin',
      permissions: JSON.stringify([
        'deployment_create',
        'deployment_edit',
        'deployment_delete',
        'user_management',
        'service_request_manage',
        'system_settings'
      ]),
      is_active: true,
      created_at: new Date(),
      updated_at: new Date()
    }], {});

    console.log('✅ Super admin user created:');
    console.log('   Email: admin@sports2.com');
    console.log('   Password: admin123!');
    console.log('   ⚠️  Please change this password after first login!');
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.bulkDelete('admin_users', {
      email: 'admin@sports2.com'
    }, {});
  }
};
