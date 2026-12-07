module.exports = {
    apps: [{
      name: 'peta-poi-vira',
      script: 'server.js',
      env: { PORT: 3005, HOST: '127.0.0.1' } // sesuai proxy_pass nginx
    }]
  }