//! What runs on this computer for Jev's local mode: Teacher, which orders the
//! purchases of a build ([`teacher`]), and the ticket that gives up on an ask.
//! The local mode asks no text question: there is no language model here.

pub mod teacher;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum LocalError {
    /// Dropped by `cancel`: the page gave up on it.
    #[error("local Jev ask cancelled")]
    Cancelled,
    #[error("local Jev failed: {0}")]
    Runtime(String),
}

/// Each ask has its own deadline, including time spent waiting for the model.
#[derive(Clone)]
pub struct Ticket {
    deadline: Instant,
    cancelled: Arc<AtomicBool>,
}

impl Ticket {
    pub fn new(timeout: Duration) -> Self {
        Self { deadline: Instant::now() + timeout, cancelled: Arc::default() }
    }

    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::SeqCst);
    }

    pub fn expired(&self) -> bool {
        Instant::now() >= self.deadline
    }

    pub fn remaining(&self) -> Duration {
        self.deadline.saturating_duration_since(Instant::now())
    }

    pub fn stopped(&self) -> bool {
        self.cancelled.load(Ordering::SeqCst) || self.expired()
    }

    pub fn check(&self) -> Result<(), LocalError> {
        if self.expired() {
            return Err(LocalError::Runtime("local Jev timed out".into()));
        }
        if self.stopped() {
            return Err(LocalError::Cancelled);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancellation_is_per_ticket_and_an_expired_one_reads_as_timed_out() {
        let first = Ticket::new(Duration::from_secs(120));
        let other = Ticket::new(Duration::from_secs(120));
        first.clone().cancel();
        assert_eq!(first.check(), Err(LocalError::Cancelled));
        assert!(other.check().is_ok());
        assert_eq!(Ticket::new(Duration::ZERO).check(), Err(LocalError::Runtime("local Jev timed out".into())));
    }
}
