import type { GuestLibrary } from './catalog'
import { planPlacement, shelves } from './nook'
import { ReadingNook } from './ReadingNook'

// Ordered left to right, one row per shelf. The first hex digit sets the binding.
const rows = [
  [
    ['0', 'Emma', 'Jane Austen'],
    ['1', 'Jane Eyre', 'Charlotte Brontë'],
    ['2', 'Middlemarch', 'George Eliot'],
    ['1', 'Little Women', 'Louisa May Alcott'],
    ['0', 'Villette', 'Charlotte Brontë'],
    ['2', 'Persuasion', 'Jane Austen'],
    ['2', 'North and South', 'Elizabeth Gaskell'],
    ['1', 'The Awakening', 'Kate Chopin'],
  ],
  [
    ['1', 'Frankenstein', 'Mary Shelley'],
    ['2', 'Dracula', 'Bram Stoker'],
    ['0', 'The Time Machine', 'H. G. Wells'],
    ['0', 'The Lost World', 'Arthur Conan Doyle'],
    ['1', 'Carmilla', 'Sheridan Le Fanu'],
    ['2', 'The Invisible Man', 'H. G. Wells'],
    ['1', 'The Moonstone', 'Wilkie Collins'],
    ['0', 'The Odyssey', 'Homer'],
    ['2', 'The Tempest', 'William Shakespeare'],
    ['1', 'The Raven', 'Edgar Allan Poe'],
  ],
  [
    ['2', 'Moby-Dick', 'Herman Melville'],
    ['1', 'Treasure Island', 'Robert Louis Stevenson'],
    ['0', 'Kim', 'Rudyard Kipling'],
    ['1', 'The Call of the Wild', 'Jack London'],
    ['0', 'The Secret Garden', 'Frances Hodgson Burnett'],
    ['2', 'Black Beauty', 'Anna Sewell'],
    ['0', 'Heidi', 'Johanna Spyri'],
  ],
]

const samples: GuestLibrary = { books: [], placements: [] }
rows.forEach((row, shelf) => {
  row.forEach(([binding, title, author], column) => {
    const id = `${binding}-demo-${shelf}-${column}`
    samples.books.push({
      id, title, author, completed: true, completionDate: null, edition: null, isbn: null, cover: null,
    })
    samples.placements.push(planPlacement(samples.placements, id, shelves[shelf][column], `copy-${id}`))
  })
})

export function Demonstration() {
  return <>
    <p className="storage">Choose Explore to walk through the nook. Sample books stay in the demo.</p>
    <ReadingNook library={samples} demo />
    <div className="sample-shelves">
      {rows.map((row, index) => (
        <section key={index} aria-label={`Shelf ${index + 1}`}>
          <h2>Shelf {index + 1}</h2>
          <ul>
            {row.map(([binding, title, author]) => (
              <li key={title} data-binding={binding}><div><h3>{title}</h3><p>{author}</p></div></li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  </>
}
