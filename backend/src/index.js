const app = require('./app');
const { cekDistribusiOtomatisHarian } = require('./controllers/voucher.controller');

const port = process.env.PORT || 3000;

if (require.main === module) {
  app.listen(port, () => {
    console.log(`Server is running on port ${port}`);
    // Cek jadwal distribusi otomatis voucher bulanan saat berjalan di server non-serverless
    cekDistribusiOtomatisHarian();
    setInterval(() => {
      cekDistribusiOtomatisHarian();
    }, 6 * 60 * 60 * 1000);
  });
}

module.exports = app;
