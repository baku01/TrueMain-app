//! Draft-time approximation of Teacher, with one ten-player sequence per purchase.
mod features;
mod network;

use candle_core::{Device, Tensor};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::{Cursor, Read};

pub const BYTES: usize = 34_633_561;
pub const URL: &str = "https://drive.usercontent.google.com/download?id=1MM6YV6aXMOkqnT0As9RzI5S3SVdgj50t&export=download&confirm=t";
const SHA256: &str = "06be2680a1b258a126fa645bc00c84ca16ff2f92a85fc38bc39d158b8d562fd4";

pub fn verified(bytes: &[u8]) -> bool {
    bytes.len() == BYTES && format!("{:x}", Sha256::digest(bytes)) == SHA256
}

type Weights = HashMap<String, Tensor>;

// The hash pins both the storage order and the shapes. Read only the first
// 66 raw little-endian tensors, never the pickle or optimizer state.
fn decode(bytes: &[u8]) -> Result<Weights, String> {
    if !verified(bytes) {
        return Err("Teacher: checkpoint integrity check failed".into());
    }
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|e| e.to_string())?;
    let mut weights = HashMap::new();
    let mut pair = |name: &str, rows: usize, cols: usize| -> Result<(), String> {
        for suffix in ["weight", "bias"] {
            let path = format!("best_model/data/{}", weights.len());
            let mut entry = archive.by_name(&path).map_err(|e| e.to_string())?;
            let shape = if suffix == "bias" || cols == 0 {
                vec![rows]
            } else {
                vec![rows, cols]
            };
            let mut raw = vec![0; shape.iter().product::<usize>() * 4];
            if entry.size() != raw.len() as u64 {
                return Err(format!("Teacher: unexpected shape for {name}"));
            }
            entry.read_exact(&mut raw).map_err(|e| e.to_string())?;
            let data = raw
                .chunks_exact(4)
                .map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]))
                .collect::<Vec<_>>();
            let tensor = Tensor::from_vec(data, shape, &Device::Cpu).map_err(|e| e.to_string())?;
            let sep = if name.ends_with("in_proj") { "_" } else { "." };
            weights.insert(format!("{name}{sep}{suffix}"), tensor);
        }
        Ok(())
    };
    pair("projection", 256, 448)?;
    pair("condition_mlp.0", 256, 38)?;
    pair("condition_mlp.2", 256, 256)?;
    for i in 0..4 {
        for (name, rows, cols) in [
            ("norm1", 256, 0),
            ("attn.in_proj", 768, 256),
            ("attn.out_proj", 256, 256),
            ("film.linear", 512, 256),
            ("norm2", 256, 0),
            ("ffn.0", 512, 256),
            ("ffn.3", 256, 512),
        ] {
            pair(&format!("blocks.{i}.{name}"), rows, cols)?;
        }
    }
    pair("norm_out", 256, 0)?;
    pair("head", 208, 256)?;
    Ok(weights)
}

pub struct Teacher {
    cpu: Weights,
    gpu: Option<Weights>,
    warming: Option<std::thread::JoinHandle<Option<Weights>>>,
}

impl Teacher {
    pub fn load(bytes: &[u8]) -> Result<Self, String> {
        let cpu = decode(bytes)?;
        #[cfg(target_os = "macos")]
        let warming = {
            // Metal can spend seconds compiling kernels on first use. Use
            // CPU until one complete, synchronized forward pass succeeds.
            let weights = cpu.clone();
            std::thread::Builder::new()
                .name("teacher-metal".into())
                .spawn(move || {
                    let device = Device::new_metal(0).ok()?;
                    let gpu = weights
                        .iter()
                        .map(|(key, t)| Ok((key.clone(), t.to_device(&device)?)))
                        .collect::<candle_core::Result<Weights>>()
                        .ok()?;
                    let output = network::predict(&gpu, &[0.; 4480], &[0.; 38], 0).ok()?;
                    output.iter().all(|x| x.is_finite()).then_some(gpu)
                })
                .ok()
        };
        #[cfg(not(target_os = "macos"))]
        let warming = None;
        Ok(Self {
            cpu,
            gpu: None,
            warming,
        })
    }

    pub fn rank(
        &mut self,
        champions: &[u32],
        roles: &[String],
        items: &[u32],
        runes: &[u32],
        slot: usize,
        candidates: &[u32],
    ) -> Result<Vec<u32>, String> {
        let (players, condition, ids) = features::encode(champions, roles, items, runes, slot)?;
        if self
            .warming
            .as_ref()
            .is_some_and(|worker| worker.is_finished())
        {
            self.gpu = self
                .warming
                .take()
                .and_then(|worker| worker.join().ok().flatten());
        }
        let predict = |weights: &Weights| {
            network::predict(weights, &players, &condition, 0)
                .ok()
                .filter(|v| v.len() == ids.len() && v.iter().all(|x| x.is_finite()))
        };
        let metal = self.gpu.as_ref().and_then(predict);
        let logits = match metal {
            Some(logits) => logits,
            None => {
                self.gpu = None;
                predict(&self.cpu).ok_or("Teacher: could not score purchases")?
            }
        };
        let mut ranked = ids
            .into_iter()
            .zip(logits)
            .filter(|(id, _)| candidates.contains(id) && !items.contains(id))
            .collect::<Vec<_>>();
        ranked.sort_by(|a, b| b.1.total_cmp(&a.1));
        Ok(ranked.into_iter().map(|(id, _)| id).collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_untrusted_weights() {
        assert!(Teacher::load(b"bad download").is_err());
    }

    #[test]
    #[ignore = "CI downloads the pinned checkpoint"]
    fn teacher_checkpoint() {
        let bytes = std::fs::read(std::env::var("TEACHER_CHECKPOINT").unwrap()).unwrap();
        let start = std::time::Instant::now();
        let mut teacher = Teacher::load(&bytes).unwrap();
        eprintln!("Teacher load {:?}", start.elapsed());
        let champs = [22, 1, 2, 3, 4, 5, 6, 7, 8, 9];
        let roles = ["BOTTOM".to_owned()];
        let (players, condition, ids) = features::encode(&champs, &roles, &[], &[], 1).unwrap();
        let first = teacher.rank(&champs, &roles, &[], &[], 1, &ids).unwrap();
        assert_eq!(first.len(), ids.len());
        eprintln!("Teacher load + first purchase {:?}", start.elapsed());
        if let Some(worker) = teacher.warming.take() {
            teacher.gpu = worker.join().unwrap();
        }
        eprintln!("Teacher initialization incl. warmup {:?}", start.elapsed());
        let cpu = network::predict(&teacher.cpu, &players, &condition, 0).unwrap();
        if let Some(gpu) = &teacher.gpu {
            let metal = network::predict(gpu, &players, &condition, 0).unwrap();
            assert!(metal.iter().zip(&cpu).all(|(a, b)| (a - b).abs() < 0.01));
        }
        for _ in 0..2 {
            let mut held = vec![];
            let start = std::time::Instant::now();
            for slot in 1..=6 {
                let ranked = teacher
                    .rank(&champs, &roles, &held, &[], slot, &ids)
                    .unwrap();
                assert_eq!(ranked.len(), ids.len() - held.len());
                assert!(!held.contains(&ranked[0]));
                held.push(ranked[0]);
            }
            eprintln!(
                "Teacher six passes {:?}, Metal={}",
                start.elapsed(),
                teacher.gpu.is_some()
            );
            teacher.gpu = None;
        }
    }
}
