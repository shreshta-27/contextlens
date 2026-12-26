import {Search} from "lucide-react"
import SearchForm from "../components/SearchForm.jsx";import SearchResults from "../components/SearchResults.jsx"
export default function Playground({workspace}){return (<>
          <h1>Search playground</h1>
          <p className="lead">
            Find sources, inspect sections, and retrieve exact evidence.
          </p>
<SearchForm {...workspace}/><SearchResults {...workspace}/>
</>)}
