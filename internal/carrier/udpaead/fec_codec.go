package udpaead

import (
	"errors"
	"fmt"
)

var (
	ErrTooFewShards      = errors.New("fec: too few shards to reconstruct")
	ErrInvalidShardCount = errors.New("fec: invalid shard counts")
	ErrShardSizeMismatch = errors.New("fec: shard sizes do not match")
)

// GF(2^8) Galois Field arithmetic using generator polynomial 0x11d (x^8 + x^4 + x^3 + x^2 + 1).
var (
	gfExp [512]byte
	gfLog [256]byte
)

func init() {
	var x byte = 1
	for i := 0; i < 255; i++ {
		gfExp[i] = x
		gfExp[i+255] = x
		gfLog[x] = byte(i)
		// Multiply by alpha (x) in GF(2^8)
		if x&0x80 != 0 {
			x = (x << 1) ^ 0x1d
		} else {
			x <<= 1
		}
	}
	gfExp[255] = 1
	gfExp[510] = 1
	gfLog[0] = 0 // Not mathematically defined, but safe sentinel
}

func gfMul(a, b byte) byte {
	if a == 0 || b == 0 {
		return 0
	}
	return gfExp[int(gfLog[a])+int(gfLog[b])]
}

func gfDiv(a, b byte) byte {
	if a == 0 {
		return 0
	}
	if b == 0 {
		panic("gfDiv: division by zero")
	}
	return gfExp[(int(gfLog[a])-int(gfLog[b])+255)%255]
}

func gfInv(a byte) byte {
	if a == 0 {
		panic("gfInv: division by zero")
	}
	return gfExp[255-int(gfLog[a])]
}

// gfMatrix represents a matrix of GF(2^8) elements.
type gfMatrix struct {
	rows, cols int
	data       []byte
}

func newGFMatrix(rows, cols int) *gfMatrix {
	return &gfMatrix{
		rows: rows,
		cols: cols,
		data: make([]byte, rows*cols),
	}
}

func (m *gfMatrix) get(r, c int) byte {
	return m.data[r*m.cols+c]
}

func (m *gfMatrix) set(r, c int, val byte) {
	m.data[r*m.cols+c] = val
}

// multiply multiplies m (rows x cols) by rhs (cols x rhsCols) -> (rows x rhsCols).
func (m *gfMatrix) multiply(rhs *gfMatrix) *gfMatrix {
	if m.cols != rhs.rows {
		panic("matrix dimension mismatch for multiplication")
	}
	res := newGFMatrix(m.rows, rhs.cols)
	for r := 0; r < m.rows; r++ {
		for c := 0; c < rhs.cols; c++ {
			var sum byte
			for k := 0; k < m.cols; k++ {
				sum ^= gfMul(m.get(r, k), rhs.get(k, c))
			}
			res.set(r, c, sum)
		}
	}
	return res
}

// invert computes the inverse of a square matrix using Gauss-Jordan elimination.
func (m *gfMatrix) invert() (*gfMatrix, error) {
	if m.rows != m.cols {
		return nil, errors.New("cannot invert non-square matrix")
	}
	n := m.rows
	// Augmented matrix [m | I]
	aug := newGFMatrix(n, 2*n)
	for r := 0; r < n; r++ {
		for c := 0; c < n; c++ {
			aug.set(r, c, m.get(r, c))
		}
		aug.set(r, n+r, 1)
	}

	for col := 0; col < n; col++ {
		// Find pivot
		pivotRow := -1
		for r := col; r < n; r++ {
			if aug.get(r, col) != 0 {
				pivotRow = r
				break
			}
		}
		if pivotRow == -1 {
			return nil, errors.New("matrix is singular and cannot be inverted")
		}

		// Swap rows if necessary
		if pivotRow != col {
			for c := 0; c < 2*n; c++ {
				v1 := aug.get(col, c)
				v2 := aug.get(pivotRow, c)
				aug.set(col, c, v2)
				aug.set(pivotRow, c, v1)
			}
		}

		// Scale pivot row so pivot element is 1
		scale := gfInv(aug.get(col, col))
		for c := 0; c < 2*n; c++ {
			aug.set(col, c, gfMul(aug.get(col, c), scale))
		}

		// Eliminate column in all other rows
		for r := 0; r < n; r++ {
			if r != col {
				factor := aug.get(r, col)
				if factor != 0 {
					for c := 0; c < 2*n; c++ {
						current := aug.get(r, c)
						aug.set(r, c, current^gfMul(factor, aug.get(col, c)))
					}
				}
			}
		}
	}

	// Extract inverted matrix from right half
	inv := newGFMatrix(n, n)
	for r := 0; r < n; r++ {
		for c := 0; c < n; c++ {
			inv.set(r, c, aug.get(r, n+c))
		}
	}
	return inv, nil
}

// Cauchy matrix generator: C_{i,j} = 1 / (x_i ^ y_j) where x and y are distinct sets.
func newCauchyMatrix(dataShards, parityShards int) *gfMatrix {
	rows := parityShards
	cols := dataShards
	m := newGFMatrix(rows, cols)
	for r := 0; r < rows; r++ {
		for c := 0; c < cols; c++ {
			x := byte(r + dataShards)
			y := byte(c)
			m.set(r, c, gfInv(x^y))
		}
	}
	return m
}

// ReedSolomonCodec implements encoding and decoding for Forward Error Correction.
type ReedSolomonCodec struct {
	dataShards   int
	parityShards int
	totalShards  int
	encMatrix    *gfMatrix // (parityShards x dataShards)
}

// NewReedSolomonCodec creates a new codec for dataShards data and parityShards parity.
func NewReedSolomonCodec(dataShards, parityShards int) (*ReedSolomonCodec, error) {
	if dataShards <= 0 || parityShards <= 0 {
		return nil, ErrInvalidShardCount
	}
	if dataShards+parityShards > 256 {
		return nil, fmt.Errorf("fec: total shards (%d) exceeds GF(2^8) limit of 256", dataShards+parityShards)
	}

	return &ReedSolomonCodec{
		dataShards:   dataShards,
		parityShards: parityShards,
		totalShards:  dataShards + parityShards,
		encMatrix:    newCauchyMatrix(dataShards, parityShards),
	}, nil
}

// Encode generates parityShards parity shards from dataShards data shards.
// All shards must be the exact same length.
func (c *ReedSolomonCodec) Encode(data [][]byte) ([][]byte, error) {
	if len(data) != c.dataShards {
		return nil, fmt.Errorf("fec encode: expected %d data shards, got %d", c.dataShards, len(data))
	}
	shardLen := len(data[0])
	for i := 1; i < c.dataShards; i++ {
		if len(data[i]) != shardLen {
			return nil, ErrShardSizeMismatch
		}
	}

	parity := make([][]byte, c.parityShards)
	for p := 0; p < c.parityShards; p++ {
		parity[p] = make([]byte, shardLen)
		for d := 0; d < c.dataShards; d++ {
			coeff := c.encMatrix.get(p, d)
			if coeff == 0 {
				continue
			}
			src := data[d]
			dst := parity[p]
			for byteIdx := 0; byteIdx < shardLen; byteIdx++ {
				dst[byteIdx] ^= gfMul(coeff, src[byteIdx])
			}
		}
	}
	return parity, nil
}

// Reconstruct recovers missing shards if at least dataShards shards are present.
// shards is a slice of length totalShards where missing shards are set to nil.
// On return, missing data shards are populated.
func (c *ReedSolomonCodec) Reconstruct(shards [][]byte) error {
	if len(shards) != c.totalShards {
		return fmt.Errorf("fec reconstruct: expected %d shards, got %d", c.totalShards, len(shards))
	}

	// Find non-nil shard size
	shardLen := -1
	for _, s := range shards {
		if s != nil {
			shardLen = len(s)
			break
		}
	}
	if shardLen == -1 {
		return ErrTooFewShards
	}

	// Check if all data shards are already present
	hasAllData := true
	for i := 0; i < c.dataShards; i++ {
		if shards[i] == nil {
			hasAllData = false
			break
		}
	}
	if hasAllData {
		return nil
	}

	// Count available shards
	subRows := make([]int, 0, c.dataShards)
	for i := 0; i < c.totalShards && len(subRows) < c.dataShards; i++ {
		if shards[i] != nil {
			subRows = append(subRows, i)
		}
	}
	if len(subRows) < c.dataShards {
		return ErrTooFewShards
	}

	// Build the submatrix for decoding:
	// If shard i < dataShards: row i is identity (row i of I_K)
	// If shard i >= dataShards: row i is row (i - dataShards) of encMatrix
	subMatrix := newGFMatrix(c.dataShards, c.dataShards)
	for r, shardIdx := range subRows {
		if shardIdx < c.dataShards {
			for col := 0; col < c.dataShards; col++ {
				if col == shardIdx {
					subMatrix.set(r, col, 1)
				} else {
					subMatrix.set(r, col, 0)
				}
			}
		} else {
			parityRow := shardIdx - c.dataShards
			for col := 0; col < c.dataShards; col++ {
				subMatrix.set(r, col, c.encMatrix.get(parityRow, col))
			}
		}
	}

	// Invert the submatrix
	invMatrix, err := subMatrix.invert()
	if err != nil {
		return fmt.Errorf("fec invert: %w", err)
	}

	// Reconstruct the missing data shards
	for d := 0; d < c.dataShards; d++ {
		if shards[d] != nil {
			continue // Already present
		}
		shards[d] = make([]byte, shardLen)
		for r, shardIdx := range subRows {
			coeff := invMatrix.get(d, r)
			if coeff == 0 {
				continue
			}
			src := shards[shardIdx]
			dst := shards[d]
			for byteIdx := 0; byteIdx < shardLen; byteIdx++ {
				dst[byteIdx] ^= gfMul(coeff, src[byteIdx])
			}
		}
	}

	return nil
}
