pub mod actions;
pub mod archive;
pub mod conflict;
mod copy;
pub mod fs;
pub mod sftp;
pub(crate) mod size_limits;
pub mod smb;
pub mod svg;
pub mod tags;
pub mod transfers;
mod trash;
pub mod volumes;
#[cfg(test)]
pub(crate) mod test_dir;
