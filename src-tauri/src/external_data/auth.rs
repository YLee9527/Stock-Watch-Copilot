use std::collections::BTreeSet;
use std::net::{IpAddr, SocketAddr};
use std::path::Path;

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use ring::{hmac, rand};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{contract::Scope, sync::Access};

const MAX_TOKENS: usize = 24;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Config {
    pub enabled: bool,
    pub allow_lan: bool,
    pub address: IpAddr,
    pub port: u16,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            enabled: false,
            allow_lan: false,
            address: IpAddr::V4(std::net::Ipv4Addr::LOCALHOST),
            port: 17680,
        }
    }
}

impl Config {
    pub fn socket(&self) -> Result<SocketAddr, &'static str> {
        let allowed = self.address.is_loopback()
            || (self.allow_lan
                && matches!(self.address, IpAddr::V4(address) if address.is_private()));
        if !allowed || self.port == 0 {
            return Err("invalid_address");
        }
        Ok(SocketAddr::new(self.address, self.port))
    }
}

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Preferences {
    pub config: Config,
    pub tokens: Vec<Token>,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Token {
    pub id: Uuid,
    pub label: String,
    pub scopes: BTreeSet<Scope>,
    revision: Uuid,
    digest: [u8; 32],
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TokenInfo {
    pub id: Uuid,
    pub label: String,
    pub scopes: BTreeSet<Scope>,
}

impl From<&Token> for TokenInfo {
    fn from(token: &Token) -> Self {
        Self {
            id: token.id,
            label: token.label.clone(),
            scopes: token.scopes.clone(),
        }
    }
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum TokenAction {
    Create {
        label: String,
        scopes: BTreeSet<Scope>,
    },
    Update {
        id: Uuid,
        label: String,
        scopes: BTreeSet<Scope>,
    },
    Rotate {
        id: Uuid,
    },
    Revoke {
        id: Uuid,
    },
}

#[derive(Serialize)]
pub struct IssuedToken {
    pub id: Uuid,
    pub secret: String,
}

impl Preferences {
    pub fn load(path: &Path) -> Result<Self, &'static str> {
        let bytes = match std::fs::read(path) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return Ok(Self::default())
            }
            Err(_) => return Err("settings_read_failed"),
        };
        let prefs: Self = serde_json::from_slice(&bytes).map_err(|_| "settings_read_failed")?;
        prefs.config.socket()?;
        if prefs.tokens.len() > MAX_TOKENS {
            return Err("settings_read_failed");
        }
        Ok(prefs)
    }

    pub fn save(&self, path: &Path) -> Result<(), &'static str> {
        use std::io::Write;
        let temp = path.with_extension(format!("{}.tmp", Uuid::new_v4()));
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }

        let bytes = serde_json::to_vec(self).map_err(|_| "settings_write_failed")?;
        let mut file = options.open(&temp).map_err(|_| "settings_write_failed")?;
        let result = file.write_all(&bytes).and_then(|()| file.sync_all());
        drop(file);
        if result.and_then(|()| std::fs::rename(&temp, path)).is_err() {
            let _ = std::fs::remove_file(temp);
            return Err("settings_write_failed");
        }
        Ok(())
    }

    pub fn edit(&mut self, action: TokenAction) -> Result<Option<IssuedToken>, &'static str> {
        match action {
            TokenAction::Create { label, scopes } => {
                if self.tokens.len() >= MAX_TOKENS {
                    return Err("too_many_tokens");
                }
                let label = validate_label(&label)?;
                let id = Uuid::new_v4();
                let (token, secret) = issue(id, label, scopes)?;
                self.tokens.push(token);
                Ok(Some(IssuedToken { id, secret }))
            }
            TokenAction::Update { id, label, scopes } => {
                let token = self.find(id)?;
                token.label = validate_label(&label)?;
                if token.scopes != scopes {
                    token.scopes = scopes;
                    token.revision = Uuid::new_v4();
                }
                Ok(None)
            }
            TokenAction::Rotate { id } => {
                let token = self.find(id)?;
                let (replacement, secret) = issue(id, token.label.clone(), token.scopes.clone())?;
                *token = replacement;
                Ok(Some(IssuedToken { id, secret }))
            }
            TokenAction::Revoke { id } => {
                let _ = self.find(id)?;
                self.tokens.retain(|token| token.id != id);
                Ok(None)
            }
        }
    }

    fn find(&mut self, id: Uuid) -> Result<&mut Token, &'static str> {
        self.tokens
            .iter_mut()
            .find(|token| token.id == id)
            .ok_or("token_not_found")
    }

    pub fn authenticate(&self, secret: &str) -> Option<Access> {
        let (id, key) = secret.split_once('.')?;
        let id = Uuid::parse_str(id).ok()?;
        if key.len() != 43 {
            return None;
        }
        let token = self.tokens.iter().find(|token| token.id == id)?;
        let comparison = hmac::Key::new(hmac::HMAC_SHA256, &token.digest);
        let submitted = hmac::Key::new(hmac::HMAC_SHA256, &digest(secret));
        let tag = hmac::sign(&submitted, b"external-data-auth");
        hmac::verify(&comparison, b"external-data-auth", tag.as_ref()).ok()?;
        Some(Access {
            token: id,
            revision: token.revision,
            scopes: token.scopes.clone(),
        })
    }

    pub fn permits(&self, access: &Access) -> bool {
        self.tokens
            .iter()
            .any(|token| token.id == access.token && token.revision == access.revision)
    }
}

fn validate_label(label: &str) -> Result<String, &'static str> {
    let label = label.trim();
    if label.is_empty() || label.chars().count() > 60 || label.chars().any(char::is_control) {
        return Err("invalid_token_label");
    }
    Ok(label.to_owned())
}

fn issue(
    id: Uuid,
    label: String,
    scopes: BTreeSet<Scope>,
) -> Result<(Token, String), &'static str> {
    let random =
        rand::generate::<[u8; 32]>(&rand::SystemRandom::new()).map_err(|_| "random_unavailable")?;
    let secret = format!("{id}.{}", URL_SAFE_NO_PAD.encode(random.expose()));
    Ok((
        Token {
            id,
            label,
            scopes,
            revision: Uuid::new_v4(),
            digest: digest(&secret),
        },
        secret,
    ))
}

fn digest(secret: &str) -> [u8; 32] {
    ring::digest::digest(&ring::digest::SHA256, secret.as_bytes())
        .as_ref()
        .try_into()
        .unwrap()
}
