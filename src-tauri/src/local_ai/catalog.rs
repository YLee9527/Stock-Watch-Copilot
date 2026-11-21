use serde::{Deserialize, Serialize};

use super::Asset;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
pub enum ModelId {
    #[serde(rename = "qwen3.5-0.8b")]
    Small,
    #[serde(rename = "qwen3.5-2b")]
    Compact,
    #[serde(rename = "qwen3.5-4b")]
    Balanced,
    #[serde(rename = "qwen3.5-9b")]
    Large,
}

pub(super) struct Model {
    pub(super) id: ModelId,
    pub(super) name: &'static str,
    pub(super) file: &'static str,
    pub(super) asset: Asset,
    mac_ram_gib: u8,
    windows_ram_gib: u8,
}

pub(super) const MODELS: [Model; 4] = [
    Model {
        id: ModelId::Small,
        name: "Qwen3.5-0.8B Q4_K_M",
        file: "Qwen3.5-0.8B-Q4_K_M.gguf",
        asset: Asset {
            url: "https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/6ab461498e2023f6e3c1baea90a8f0fe38ab64d0/Qwen3.5-0.8B-Q4_K_M.gguf",
            bytes: 532_517_120,
            sha: "bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517",
        },
        mac_ram_gib: 6,
        windows_ram_gib: 8,
    },
    Model {
        id: ModelId::Compact,
        name: "Qwen3.5-2B Q4_K_M",
        file: "Qwen3.5-2B-Q4_K_M.gguf",
        asset: Asset {
            url: "https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/1c466474d208da1a7c4b8cb87ebcdac78f160e34/Qwen3.5-2B-Q4_K_M.gguf",
            bytes: 1_280_835_840,
            sha: "aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223",
        },
        mac_ram_gib: 8,
        windows_ram_gib: 12,
    },
    Model {
        id: ModelId::Balanced,
        name: "Qwen3.5-4B Q4_K_M",
        file: "Qwen3.5-4B-Q4_K_M.gguf",
        asset: Asset {
            url: "https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/resolve/e87f176479d0855a907a41277aca2f8ee7a09523/Qwen3.5-4B-Q4_K_M.gguf",
            bytes: 2_740_937_888,
            sha: "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4",
        },
        mac_ram_gib: 16,
        windows_ram_gib: 16,
    },
    Model {
        id: ModelId::Large,
        name: "Qwen3.5-9B Q4_K_M",
        file: "Qwen3.5-9B-Q4_K_M.gguf",
        asset: Asset {
            url: "https://huggingface.co/unsloth/Qwen3.5-9B-GGUF/resolve/3885219b6810b007914f3a7950a8d1b469d598a5/Qwen3.5-9B-Q4_K_M.gguf",
            bytes: 5_680_522_464,
            sha: "03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8",
        },
        mac_ram_gib: 24,
        windows_ram_gib: 32,
    },
];

impl ModelId {
    pub(super) fn model(self) -> &'static Model {
        MODELS
            .iter()
            .find(|m| m.id == self)
            .expect("model catalog entry")
    }

    pub(super) fn download_code(self) -> u8 {
        MODELS
            .iter()
            .position(|m| m.id == self)
            .expect("model catalog entry") as u8
            + 2
    }
}

impl Model {
    pub(super) fn ram_gib(&self, windows: bool) -> u8 {
        if windows {
            self.windows_ram_gib
        } else {
            self.mac_ram_gib
        }
    }
}

pub(super) fn recommend(memory: Option<u64>, windows: bool) -> Option<ModelId> {
    let memory = memory?;
    MODELS
        .iter()
        .rev()
        .find(|m| memory >= u64::from(m.ram_gib(windows)) * 1024_u64.pow(3))
        .map(|m| m.id)
}

#[cfg(test)]
#[test]
fn recommends_by_ram_and_runtime_platform() {
    let gib = 1024_u64.pow(3);
    assert_eq!(recommend(None, false), None);
    assert_eq!(recommend(Some(7 * gib), true), None);
    assert_eq!(recommend(Some(8 * gib), true), Some(ModelId::Small));
    assert_eq!(recommend(Some(8 * gib), false), Some(ModelId::Compact));
    assert_eq!(recommend(Some(16 * gib), false), Some(ModelId::Balanced));
    assert_eq!(recommend(Some(24 * gib), true), Some(ModelId::Balanced));
    assert_eq!(recommend(Some(24 * gib), false), Some(ModelId::Large));
    assert_eq!(recommend(Some(32 * gib), true), Some(ModelId::Large));
}
