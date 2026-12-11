//! Kleiner Byte-Leser für das Unreal-Speicherformat (Little Endian).

#[derive(Debug, Clone)]
pub struct ReadError(pub String);

impl std::fmt::Display for ReadError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for ReadError {}

pub type R<T> = Result<T, ReadError>;

pub fn err<T>(msg: impl Into<String>) -> R<T> {
    Err(ReadError(msg.into()))
}

pub struct Reader<'a> {
    pub b: &'a [u8],
    pub p: usize,
}

macro_rules! num {
    ($name:ident, $t:ty, $n:expr) => {
        #[inline]
        pub fn $name(&mut self) -> R<$t> {
            let s = self.take($n)?;
            Ok(<$t>::from_le_bytes(s.try_into().unwrap()))
        }
    };
}

impl<'a> Reader<'a> {
    pub fn new(b: &'a [u8]) -> Self {
        Reader { b, p: 0 }
    }

    #[inline]
    pub fn take(&mut self, n: usize) -> R<&'a [u8]> {
        if n > self.b.len().saturating_sub(self.p) {
            return err(format!("Ende der Daten erreicht bei Byte {} (wollte {} lesen)", self.p, n));
        }
        let s = &self.b[self.p..self.p + n];
        self.p += n;
        Ok(s)
    }

    #[inline]
    pub fn skip(&mut self, n: usize) -> R<()> {
        self.take(n).map(|_| ())
    }

    pub fn left(&self) -> usize {
        self.b.len().saturating_sub(self.p)
    }

    num!(u8, u8, 1);
    num!(i8, i8, 1);
    num!(u16, u16, 2);
    num!(i32, i32, 4);
    num!(u32, u32, 4);
    num!(i64, i64, 8);
    num!(u64, u64, 8);
    num!(f32, f32, 4);
    num!(f64, f64, 8);

    /// FString: Länge mit Nullzeichen; negativ = UTF-16.
    pub fn string(&mut self) -> R<String> {
        let len = self.i32()?;
        if len == 0 {
            return Ok(String::new());
        }
        if len > 0 {
            let n = len as usize;
            let s = self.take(n)?;
            let s = &s[..n - 1];
            // ANSI-Strings sind Latin-1
            if s.is_ascii() {
                return Ok(unsafe { String::from_utf8_unchecked(s.to_vec()) });
            }
            return Ok(s.iter().map(|&c| c as char).collect());
        }
        let n = len.unsigned_abs() as usize;
        let s = self.take(n * 2)?;
        let units: Vec<u16> = s.chunks_exact(2).take(n - 1).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        Ok(String::from_utf16_lossy(&units))
    }

    /// Objektverweis: Levelname und Pfad. Gebraucht wird fast nur der Pfad.
    pub fn obj_ref(&mut self) -> R<String> {
        let _level = self.string()?;
        self.string()
    }
}
