-- Table structure for mutasi_stok (US-12: Bukti Mutasi Stok Gudang ke Toko)

DROP TABLE IF EXISTS `mutasi_stok`;
CREATE TABLE `mutasi_stok` (
  `id_mutasi` int NOT NULL AUTO_INCREMENT,
  `kode_mutasi` varchar(40) NOT NULL,
  `id_barang` int DEFAULT NULL,
  `snapshot_nama_barang` varchar(150) NOT NULL,
  `snapshot_barcode` varchar(50) DEFAULT NULL,
  `id_pengguna` int DEFAULT NULL,
  `tujuan` enum('Swalayan','Grosir') NOT NULL,
  `jumlah` int NOT NULL,
  `stok_gudang_sebelum` int NOT NULL DEFAULT '0',
  `stok_gudang_sesudah` int NOT NULL DEFAULT '0',
  `stok_tujuan_sebelum` int NOT NULL DEFAULT '0',
  `stok_tujuan_sesudah` int NOT NULL DEFAULT '0',
  `catatan` text,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id_mutasi`),
  UNIQUE KEY `uq_kode_mutasi` (`kode_mutasi`),
  KEY `idx_mutasi_created_at` (`created_at`),
  KEY `idx_mutasi_barang` (`id_barang`),
  KEY `idx_mutasi_pengguna` (`id_pengguna`),
  CONSTRAINT `fk_mutasi_barang` FOREIGN KEY (`id_barang`) REFERENCES `barang` (`id_barang`) ON DELETE SET NULL,
  CONSTRAINT `fk_mutasi_pengguna` FOREIGN KEY (`id_pengguna`) REFERENCES `pengguna` (`id_pengguna`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
