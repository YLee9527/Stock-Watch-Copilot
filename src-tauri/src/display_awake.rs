//! Hold only an idle-display assertion: explicit sleep/lock is still owned by macOS.
#[cfg(target_os = "macos")]
mod platform {
    use std::ffi::{c_char, c_void};

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFStringCreateWithCString(
            allocator: *const c_void,
            text: *const c_char,
            encoding: u32,
        ) -> *const c_void;
        fn CFRelease(value: *const c_void);
    }
    #[link(name = "IOKit", kind = "framework")]
    extern "C" {
        fn IOPMAssertionCreateWithName(
            kind: *const c_void,
            level: u32,
            name: *const c_void,
            id: *mut u32,
        ) -> i32;
        fn IOPMAssertionRelease(id: u32) -> i32;
    }

    pub struct Assertion(u32);
    impl Assertion {
        pub fn acquire() -> Option<Self> {
            // UTF-8 CFStrings are owned until the synchronous IOKit call returns.
            unsafe {
                let kind = CFStringCreateWithCString(
                    std::ptr::null(),
                    c"PreventUserIdleDisplaySleep".as_ptr(),
                    0x08000100,
                );
                let name = CFStringCreateWithCString(
                    std::ptr::null(),
                    c"Guanyan Desk hanging quotes".as_ptr(),
                    0x08000100,
                );
                let mut id = 0;
                let result = if kind.is_null() || name.is_null() {
                    -1
                } else {
                    IOPMAssertionCreateWithName(kind, 255, name, &mut id)
                };
                if !kind.is_null() {
                    CFRelease(kind);
                }
                if !name.is_null() {
                    CFRelease(name);
                }
                if result == 0 {
                    Some(Self(id))
                } else {
                    eprintln!("failed to keep hanging quotes display awake: {result}");
                    None
                }
            }
        }
    }
    impl Drop for Assertion {
        fn drop(&mut self) {
            unsafe {
                IOPMAssertionRelease(self.0);
            }
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod platform {
    pub struct Assertion;
    impl Assertion {
        pub fn acquire() -> Option<Self> {
            None
        }
    }
}

pub use platform::Assertion;
