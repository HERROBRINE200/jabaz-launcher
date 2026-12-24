use serde::Serialize;
use thiserror::Error;

/// Unified sanitized error type returned across backend modules and IPC boundaries.
/// Never include raw OAuth tokens, refresh tokens, passwords, or API keys in error messages.
#[derive(Debug, Error)]
pub enum LauncherError {
    #[error("Database error: {0}")]
    Database(String),

    #[error("I/O error: {0}")]
    Io(String),

    #[error("Network error: {0}")]
    Network(String),

    #[error("Serialization error: {0}")]
    Serialization(String),

    #[error("Security violation: {0}")]
    Security(String),

    #[error("Validation error: {0}")]
    Validation(String),

    #[error("Not found: {0}")]
    NotFound(String),

    #[error("Authentication error: {0}")]
    Auth(String),

    #[error("Configuration required: {0}")]
    ConfigRequired(String),

    #[error("Hash verification failed: expected {expected}, got {actual}")]
    HashMismatch { expected: String, actual: String },

    #[error("Operation cancelled")]
    Cancelled,

    #[error("Java error: {0}")]
    Java(String),

    #[error("Launch error: {0}")]
    Launch(String),

    #[error("Archive error: {0}")]
    Archive(String),

    #[error("External API error ({status}): {message}")]
    Api { status: u16, message: String },

    #[error("Internal error: {0}")]
    Internal(String),
}

impl From<rusqlite::Error> for LauncherError {
    fn from(err: rusqlite::Error) -> Self {
        Self::Database(err.to_string())
    }
}

impl From<std::io::Error> for LauncherError {
    fn from(err: std::io::Error) -> Self {
        Self::Io(err.to_string())
    }
}

impl From<serde_json::Error> for LauncherError {
    fn from(err: serde_json::Error) -> Self {
        Self::Serialization(err.to_string())
    }
}

impl From<reqwest::Error> for LauncherError {
    fn from(err: reqwest::Error) -> Self {
        // Strip query strings from error messages so API keys/tokens in URLs are never leaked.
        let status = err.status();
        let mut msg = err.without_url().to_string();
        if let Some(status) = status {
            msg = format!("HTTP {} - {}", status.as_u16(), msg);
        }
        Self::Network(msg)
    }
}

impl From<zip::result::ZipError> for LauncherError {
    fn from(err: zip::result::ZipError) -> Self {
        Self::Archive(err.to_string())
    }
}

impl Serialize for LauncherError {
    fn serialize<S>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        #[derive(Serialize)]
        struct ErrorPayload<'a> {
            code: &'a str,
            message: String,
        }
        let code = match self {
            Self::Database(_) => "DATABASE_ERROR",
            Self::Io(_) => "IO_ERROR",
            Self::Network(_) => "NETWORK_ERROR",
            Self::Serialization(_) => "SERIALIZATION_ERROR",
            Self::Security(_) => "SECURITY_ERROR",
            Self::Validation(_) => "VALIDATION_ERROR",
            Self::NotFound(_) => "NOT_FOUND",
            Self::Auth(_) => "AUTH_ERROR",
            Self::ConfigRequired(_) => "CONFIG_REQUIRED",
            Self::HashMismatch { .. } => "HASH_MISMATCH",
            Self::Cancelled => "CANCELLED",
            Self::Java(_) => "JAVA_ERROR",
            Self::Launch(_) => "LAUNCH_ERROR",
            Self::Archive(_) => "ARCHIVE_ERROR",
            Self::Api { .. } => "API_ERROR",
            Self::Internal(_) => "INTERNAL_ERROR",
        };
        ErrorPayload {
            code,
            message: self.to_string(),
        }
        .serialize(serializer)
    }
}

pub type Result<T> = std::result::Result<T, LauncherError>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_ipc_errors_with_stable_codes() {
        let err = LauncherError::Security("Path escape blocked".into());
        let json = serde_json::to_value(&err).unwrap();
        assert_eq!(json["code"], "SECURITY_ERROR");
        assert!(json["message"].as_str().unwrap().contains("Path escape"));

        let cfg = LauncherError::ConfigRequired("Client ID missing".into());
        let json2 = serde_json::to_value(&cfg).unwrap();
        assert_eq!(json2["code"], "CONFIG_REQUIRED");
    }
}
